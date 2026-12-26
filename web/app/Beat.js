// web/app/Beat.js
//
// The notes of one part of a song, on the simple page: the grid (src/ui/StepGrid.js) over the clip the part has in the chosen block (src/model/StepPattern.js), and
// adding a part that is not there yet (src/model/SongParts.js). In a song without blocks it is the track's one clip.
import { PARTS, partOf, phraseOf, surprise } from '../../src/model/SongParts.js'
import { stepsOf, toggleStep, stepAt } from '../../src/model/StepPattern.js'
import { createStepGrid } from '../../src/ui/StepGrid.js'

const HEAR_SECONDS = 0.15
const BARS = 2
const NEAR = 1e-6

/** `blocks` is from web/app/Blocks.js. */
export function createBeat (ctx, { blocks, onBack, random = Math.random }) {
  const { document, log } = ctx
  // The track on the screen, and what it was drawn as when it was opened: neither the columns nor the size of a step changes under the finger.
  let open = null
  let surprises = 0

  const grid = createStepGrid(document, { onToggle: toggle, onBack, onSurprise })
  const clipsOf = id => ctx.dispatcher.project.arrangementClips.filter(c => c.track === id && c.kind === 'midi')
  const beatsPerBar = () => ctx.dispatcher.project.transport.beatsPerBar
  /**
   * What the track plays in a block, or in all of the song for none: its clip, one with nothing in it (and no id) where it has none there, or null where
   * its clips are not one to a block.
   */
  function clipIn (id, block) {
    const clips = clipsOf(id)
    if (!block) return clips.length === 1 ? clips[0] : null
    const end = block.startBeat + block.lengthBeats
    const here = clips.filter(c => c.startBeat < end - NEAR && c.startBeat + c.lengthBeats > block.startBeat + NEAR)
    if (here.length === 0) return { id: null, kind: 'midi', startBeat: block.startBeat, lengthBeats: block.lengthBeats, notes: [] }
    const [clip] = here
    return here.length === 1 && Math.abs(clip.startBeat - block.startBeat) < NEAR && Math.abs(clip.startBeat + clip.lengthBeats - end) < NEAR ? clip : null
  }
  const clipNow = id => clipIn(id, blocks.current())
  const read = clip => stepsOf(clip, { beatsPerBar: beatsPerBar(), layout: open.layout })

  /** What the page can do with the notes of a track: `{ part }` to draw, `{ part: null }` for notes it cannot, or null where there are none. */
  function offers (id) {
    const { project } = ctx.dispatcher
    const track = project.track(id)
    const profile = track?.midiInput && ctx.dispatcher.engineNode(track.midiInput)?.profile
    if (!profile) return null
    const drums = profile.roles.some(role => role.endsWith('/DrumInstrument'))
    const { key } = project
    if (clipsOf(id).length === 0 || (!drums && key === null)) return null
    const clip = clipNow(id)
    if (!clip) return { part: null }
    // One with nothing in it does not say what it is, and the same part in another block may.
    const telling = clip.notes.length > 0 ? clip : (clipsOf(id).find(c => c.notes.length > 0) ?? clip)
    const part = partOf(telling, { drums, label: track.label, key, beatsPerBar: beatsPerBar() })
    return { part: part && stepsOf(clip, { beatsPerBar: beatsPerBar(), layout: part.layout(key) }) ? part : null }
  }

  function toggle (column, step) {
    const clip = clipNow(open.track)
    const { layout } = open
    const { step: beats } = read(clip)
    const notes = toggleStep(clip, { column, step, beats, layout })
    const result = ctx.history.edit(`notes ${open.track} ${blocks.current()?.id} ${column} ${step}`, `Change the ${open.part.words}`, d => d.apply(everywhere(notes)))
    if (!result.ok) { log(result.message, 'error'); return }
    // While it plays, it is heard when it comes round.
    const { pitches, together } = layout.columns[column]
    if (!ctx.transport.playing() && read(clipNow(open.track)).on.has(`${column}:${step}`)) hear(together ? pitches : pitches.slice(0, 1))
  }

  /** Other notes for this part of this block, to be changed. Each press is a step to undo. */
  function onSurprise () {
    const clip = clipNow(open.track)
    const bar = beatsPerBar()
    const all = read(clip).bars * bar
    const phrase = Math.min(all, BARS * bar)
    const found = surprise(open.part, ctx.dispatcher.project.key, phrase, clip.notes.filter(n => n.startBeat < phrase), random)
    const notes = []
    for (let at = 0; at < all; at += phrase) notes.push(...found.filter(n => at + n.startBeat < all).map(n => ({ ...n, startBeat: at + n.startBeat })))
    // Through the history, which closes the step of the square pressed just before.
    const result = ctx.history.edit(`surprise ${++surprises}`, 'Surprise me', d => d.apply(everywhere(notes)))
    if (!result.ok) { log(result.message, 'error'); return }
    if (!ctx.transport.playing()) ctx.transport.play().catch(error => log(error.message, 'error'))
  }

  /** The changes that give the open part these notes, in the chosen block and in each that is the same one again. */
  function everywhere (notes) {
    const block = blocks.current()
    const each = block ? blocks.read().filter(b => block.same.includes(b.id)) : [null]
    return each.map(b => {
      const clip = clipIn(open.track, b)
      return clip.id === null
        ? { op: 'addClip', track: open.track, kind: 'midi', startBeat: clip.startBeat, lengthBeats: clip.lengthBeats, notes }
        : { op: 'setClipNotes', id: clip.id, notes }
    })
  }

  function hear (pitches) {
    const { currentTime, sampleRate } = ctx.engine.context
    const frame = seconds => Math.round((currentTime + 0.05 + seconds) * sampleRate)
    ctx.dispatcher.sendEvents(ctx.dispatcher.project.track(open.track).midiInput, [
      ...pitches.map(pitch => ({ frame: frame(0), bytes: Uint8Array.from([0x90, pitch, 100]) })),
      ...pitches.map(pitch => ({ frame: frame(HEAR_SECONDS), bytes: Uint8Array.from([0x80, pitch, 0]) }))
    ])
  }

  function update () {
    const steps = read(clipNow(open.track))
    open.layout = { ...open.layout, step: Math.min(open.layout.step, steps.step) }
    grid.draw(steps, open.layout.columns)
  }

  /** The parts a song does not have, and none where it does not say its key: a grid of the wrong notes would sound wrong. */
  function missing () {
    const { project } = ctx.dispatcher
    if (project.key === null) return []
    const here = project.tracks.map(t => offers(t.id)?.part?.name ?? t.label)
    return PARTS.filter(part => !here.includes(part.name))
  }

  /** Put a part in, playing its first phrase in every block, as one step to undo. Gives its track. */
  async function add (part) {
    await ctx.history.finish()
    const { project } = ctx.dispatcher
    const { key } = project
    const bar = beatsPerBar()
    const ends = project.arrangementClips.map(c => c.startBeat + c.lengthBeats)
    const pattern = BARS * bar
    const all = { startBeat: 0, lengthBeats: Math.ceil(Math.max(pattern, ...ends) / bar) * bar, loopBeats: pattern }
    const places = blocks.read()?.map(({ startBeat, lengthBeats }) => ({ startBeat, lengthBeats, ...(lengthBeats > pattern ? { loopBeats: pattern } : {}) })) ?? [all]
    return ctx.dispatcher.grouped(async d => {
      const loaded = await d.addPlugin(new URL(`plugins/${part.plugin}/`, document.baseURI).href, {})
      if (!loaded.ok) throw new Error(loaded.message)
      const { trackId, nodeId } = loaded
      const result = d.apply([
        { op: 'setTrack', id: trackId, label: part.name },
        { op: 'setTrackChannel', track: trackId, gain: part.gain },
        ...places.map(place => ({ op: 'addClip', track: trackId, kind: 'midi', ...place, notes: phraseOf(part, key, Math.min(pattern, place.lengthBeats)) }))
      ])
      if (!result.ok) throw new Error(result.message)
      // Through here and not as changes: this is what tells the plugin as well as the session.
      for (const [symbol, value] of Object.entries(part.sounds[0].settings)) {
        const set = d.setParameter(nodeId, symbol, value)
        if (!set.ok) throw new Error(set.message)
      }
      return trackId
    }, { label: `Add ${part.name.toLowerCase()}` })
  }

  return {
    element: grid.element,
    offers,
    missing,
    add,
    /** Whether the open track, or another, can be shown: the open one for as long as what it has in the block is still a pattern. */
    has (id) {
      if (open?.track !== id) return Boolean(offers(id)?.part)
      const clip = clipsOf(id).length > 0 ? clipNow(id) : null
      return clip !== null && read(clip) !== null
    },
    update,
    show (id, label) {
      const { part } = offers(id)
      open = { track: id, part, layout: part.layout(ctx.dispatcher.project.key) }
      grid.show(label)
      update()
    },
    hide () { open = null; grid.hide() },
    focus: grid.focus,
    /** Where the music is, in beats, or null when it stops. */
    playhead (beat) {
      if (open === null) return
      const clip = clipNow(open.track)
      if (clip) grid.now(beat === null ? null : stepAt(clip, beat, open.layout.step))
    }
  }
}
