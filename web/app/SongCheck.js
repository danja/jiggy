// web/app/SongCheck.js
//
// The musical checks of the open song (src/quality/SongCheck.js), for an agent and for whoever else asks: every part and the mix from one offline render, measured as it is
// made and not kept, with the notes from the project and the sections from its regions.
import { briefReport } from '../../src/quality/Brief.js'
import { PartListener } from '../../src/quality/PartListener.js'
import { checkSong } from '../../src/quality/SongCheck.js'
import { Transport } from '../../src/engine/Transport.js'
import { clipNotes } from '../../src/engine/Scheduler.js'
import { isMidiSignal } from '../../src/model/Endpoints.js'
import { barsOf } from '../../src/model/Bars.js'
import { captureRenderSnapshot } from './TrackRender.js'

const MOST_SECONDS = 600

/** Whether a track only carries what others send it, such as a reverb. */
const isReturn = (project, track) => track.midiInput == null && !project.clips.some(c => c.track === track.id) && !project.tracks.some(t => t.output === track.id) &&
  project.sends.some(s => s.to === track.id && s.kind !== 'midi')

/** The notes a track plays, where they are the ones that sound: not where a plugin makes notes of its own from them, nor where the track carries anything else. */
function notesOf (project, track, notes) {
  const other = project.tracks.some(t => t.output === track.id) || project.sends.some(s => s.to === track.id) ||
    project.arrangementClips.some(c => c.track === track.id && c.kind === 'audio' && !c.muted) ||
    project.connections.some(c => [c.from.node, c.to.node].includes(track.midiInput) && isMidiSignal(c.signalKind))
  return other ? null : notes.get(track.midiInput)?.map(n => ({ startBeat: n.on, pitch: n.pitch })) ?? null
}

/** The bars of the song and its sections, from its regions or, with `sectionBars`, cut into equal lengths. */
export function songLayout (project, secondsAtBeat, sectionBars) {
  const map = barsOf(project.transport)
  const ends = [...project.arrangementClips.filter(c => !c.muted), ...project.regions].map(c => c.startBeat + c.lengthBeats)
  if (ends.length === 0) throw new Error('There is nothing on the timeline to check')
  const endBeat = map.barLine(Math.max(...ends))
  const bars = map.until(endBeat)
  const barAt = beat => Math.min(bars.length, map.at(beat).bar + (map.at(beat).beatInBar >= map.at(beat).beatsPerBar / 2 ? 1 : 0))
  const sections = sectionBars === undefined
    ? [...project.regions].sort((a, b) => a.startBeat - b.startBeat).map((region, i) => {
        const from = Math.min(bars.length - 1, barAt(region.startBeat))
        return { name: region.label || `Region ${i + 1}`, fromBar: from + 1, bars: Math.max(1, barAt(region.startBeat + region.lengthBeats) - from) }
      })
    : Array.from({ length: Math.ceil(bars.length / sectionBars) }, (_, i) => {
      const from = i * sectionBars
      const length = Math.min(sectionBars, bars.length - from)
      return { name: `Bars ${from + 1} to ${from + length}`, fromBar: from + 1, bars: length }
    })
  return { endBeat, endSeconds: secondsAtBeat(endBeat), sections, bars: bars.map(b => ({ seconds: secondsAtBeat(b.start), beats: b.beatsPerBar })) }
}

/**
 * Returns `check({ sectionBars, brief, expectedRevision })`. A song takes longer to render than a caller through the bridge may wait, so one that is not ready in time resolves with
 * `{ pending: true, percent }`, and asking again for the same waits for the same check.
 */
export function createSongCheck (ctx, dispatcher) {
  const patienceMs = ctx.hostConfig.bridgeCallTimeoutMs * 0.8
  let job = null

  return async function ask ({ sectionBars, brief = false, expectedRevision } = {}) {
    const { project } = dispatcher
    const { revision } = project
    if (expectedRevision !== undefined && expectedRevision !== revision) throw new Error('Stale project revision')
    if (job?.project !== project || job.revision !== revision || job.sectionBars !== sectionBars) {
      if (job?.running) throw new Error(`Revision ${job.revision} is still being checked, ${job.percent()}% done. Ask again when it is finished`)
      const next = { project, revision, sectionBars, running: true, percent: () => 0 }
      next.result = check(next).finally(() => { next.running = false })
      // One that failed is tried again, and nobody may be waiting when it does.
      next.result.catch(() => { if (job === next) job = null })
      job = next
    }
    const asked = job
    let timer
    const late = new Promise(resolve => { timer = setTimeout(resolve, patienceMs, null) })
    const report = await Promise.race([asked.result, late]).finally(() => clearTimeout(timer))
    if (!report) return { pending: true, percent: asked.percent(), revision, message: 'The song is still being rendered. Call song_check again with the same arguments for the result.' }
    if (!brief) return report
    const short = briefReport(report)
    return { revision: report.revision, ...short, parts: short.parts.map((part, i) => ({ trackId: report.parts[i].trackId, ...part })) }
  }

  async function check (job) {
    const { project, revision, sectionBars } = job
    if (ctx.bounce.busy) throw new Error('A render is already running')
    if (sectionBars !== undefined && !(Number.isInteger(sectionBars) && sectionBars > 0)) throw new Error(`sectionBars is a whole number of bars: ${sectionBars}`)
    const { sampleRate } = ctx.engine.context
    const timing = Transport.fromProject(project, sampleRate)
    const { endBeat, ...layout } = songLayout(project, beat => timing.secondsAtBeat(beat), sectionBars)
    if (layout.endSeconds > MOST_SECONDS) throw new Error(`A song of up to ${MOST_SECONDS} seconds can be checked, and this one lasts ${Math.round(layout.endSeconds)}`)

    // Those that add up to the mix: a bus stands for what feeds it.
    const silent = new Set(dispatcher.audibility().filter(a => a.silent).map(a => a.trackId))
    const tracks = project.tracks.filter(t => t.output == null && !silent.has(t.id))
    if (tracks.length === 0) throw new Error('No track plays to the master')
    const notes = clipNotes(project)
    // Taken now, since the project may be edited while its snapshot renders.
    const labels = tracks.map(t => t.label || t.id)
    const carries = new Map(tracks.map(({ id }) => [id, project.tracks.filter(t => t.output === id).map(t => t.label || t.id)]))
    const parts = tracks.map(track => ({ track, notes: notesOf(project, track, notes), derived: isReturn(project, track) }))
    const mix = new PartListener(sampleRate, { truePeak: true })
    const listeners = parts.map(p => new PartListener(sampleRate, { attacks: !p.derived && p.notes === null }))

    job.percent = () => Math.min(99, Math.round(mix.frames / sampleRate / layout.endSeconds * 100))
    const snapshot = await captureRenderSnapshot(dispatcher)
    const { errors } = await ctx.bounce.render({
      snapshot, range: { fromBeat: 0, toBeat: endBeat }, exactRange: true, announce: false,
      comparison: {
        trackIds: tracks.map(t => t.id),
        listen (channels) { [mix, ...listeners].forEach((listener, i) => listener.push(channels[2 * i], channels[2 * i + 1])) }
      }
    })
    if (errors.length > 0) throw new Error(errors.join('; '))

    const heard = parts.map(({ notes, derived }, i) => ({ notes, derived, sound: listeners[i].finish() }))
    // A track with nothing on it is no part of the song.
    const kept = heard.map((_, i) => i).filter(i => heard[i].sound.energies.some(e => e > 0) || heard[i].notes?.length > 0)
    if (kept.length === 0) throw new Error('No track made a sound')
    const report = checkSong({
      ...layout, mix: { sound: mix.finish(), finished: true },
      parts: kept.map(i => ({ ...heard[i], name: labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i]) ? labels[i] : `${labels[i]} (${tracks[i].id})` }))
    })
    return {
      revision, ...report,
      parts: report.parts.map((part, at) => {
        const { id } = tracks[kept[at]]
        return { trackId: id, ...part, ...(carries.get(id).length > 0 ? { carries: carries.get(id) } : {}) }
      })
    }
  }
}
