// tests/web/SongCheck.test.js
//
// How the studio takes a song to its checks: which tracks are parts, whose notes are known, where the sections are, and what a caller that cannot wait is told. That the
// streamed sound is whole is measured in a real Chrome by bin/check-song-check.js.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSongCheck, songLayout } from '../../web/app/SongCheck.js'
import { createTools } from '../../src/mcp/tools.js'
import { Project } from '../../src/model/Project.js'

const RATE = 8000
const midi = (track, more = {}) => ({ op: 'addClip', track, kind: 'midi', startBeat: 0, lengthBeats: 32, notes: Array.from({ length: 32 }, (_, i) => ({ startBeat: i, lengthBeats: 0.5, pitch: 60, velocity: 100 })), ...more })
const track = (id, more = {}) => [{ op: 'addTrack', id, label: more.label ?? id }, { op: 'addNode', id: `n-${id}`, track: id, pluginIri: 'https://example.org/p/' }, { op: 'setTrack', id, midiInput: `n-${id}` }]

function setup (ops, { render = null, patienceMs = 5000, silent = () => false } = {}) {
  const project = new Project()
  project.apply(ops)
  const dispatcher = { project, getNodeState: async () => null, audibility: () => project.tracks.map(t => ({ trackId: t.id, silent: t.channel.muted || silent(t.id) })) }
  const asked = []
  const bounce = {
    busy: false,
    async render (options) {
      asked.push(options.comparison.trackIds)
      if (render) await render(options)
      const seconds = options.range.toBeat / 2
      for (let at = 0; at < seconds; at++) {
        const tone = Float32Array.from({ length: RATE }, (_, i) => 0.1 * Math.sin(2 * Math.PI * 440 * i / RATE))
        options.comparison.listen(Array.from({ length: 2 * (options.comparison.trackIds.length + 1) }, () => tone))
      }
      return { errors: [] }
    }
  }
  const checkSong = createSongCheck({ engine: { context: { sampleRate: RATE } }, bounce, hostConfig: { bridgeCallTimeoutMs: patienceMs / 0.8 } }, dispatcher)
  const tool = createTools({ dispatcher, checkSong }).find(t => t.name === 'song_check')
  return { project, asked, call: args => tool.handler(args) }
}
afterEach(() => vi.useRealTimers())

describe('checking the open song', () => {
  it('takes the tracks that play to the master, once each, and says what a bus carries', async () => {
    const { call, asked } = setup([
      ...track('kick'), midi('kick'), ...track('bus'), ...track('snare'), midi('snare'), { op: 'setTrack', id: 'snare', output: 'bus' },
      ...track('hall'), { op: 'addSend', from: 'kick', to: 'hall', level: 0.5 }, { op: 'setTrack', id: 'hall', midiInput: null },
      ...track('out'), midi('out'), { op: 'setTrackChannel', track: 'out', muted: true }
    ])
    const report = await call({ sectionBars: 4 })
    expect(report.ok, report.error).toBe(true)
    expect(asked).toEqual([['kick', 'bus', 'hall']])
    expect(report.parts.map(p => [p.trackId, p.attacksFrom, p.derived, p.carries])).toEqual([['kick', 'notes', undefined, undefined], ['bus', 'sound', undefined, ['snare']], ['hall', undefined, true, undefined]])
    expect(report.parts[0].attacksPerBeat).toBe(1)
    expect(report.loudness.finished).toBe(true)
    expect(report.parts[0].sections[0]).toMatchObject({ section: report.sections[0].name, attacksPerBeat: 1 })
    const brief = await call({ sectionBars: 4, brief: true })
    expect([brief.ok, brief.revision, brief.parts.map(p => p.trackId), asked.length]).toEqual([true, report.revision, ['kick', 'bus', 'hall'], 1])
    expect(brief.parts[0]).not.toHaveProperty('sections')
  })

  it('goes by the sound where a plugin plays its own notes into the instrument, and tells tracks of one name apart', async () => {
    const { call } = setup([
      ...track('a', { label: 'Keys' }), midi('a'), { op: 'addNode', id: 'arp', track: 'a', pluginIri: 'https://example.org/arp/' },
      { op: 'addConnection', id: 'c', from: { node: 'arp', portIndex: 0 }, to: { node: 'n-a', portIndex: 0 }, signalKind: 'http://purl.org/stuff/transmissions/Midi' },
      ...track('b', { label: 'Keys' }), midi('b')
    ])
    const report = await call({})
    expect(report.parts.map(p => [p.name, p.attacksFrom])).toEqual([['Keys (a)', 'sound'], ['Keys (b)', 'notes']])
  })

  it('refuses what cannot be checked, with the reason', async () => {
    expect((await setup([...track('a')]).call({})).error).toMatch('nothing on the timeline')
    expect((await setup([...track('a'), midi('a')], { silent: () => true }).call({})).error).toMatch('No track plays')
    const { call } = setup([...track('a'), midi('a')])
    expect((await call({ expectedRevision: 99 })).error).toMatch('Stale')
    expect((await call({ sectionBars: 0 })).error).toMatch('whole number of bars')
    expect((await setup([...track('a'), midi('a', { lengthBeats: 1300 })]).call({})).error).toMatch('up to 600 seconds')
  })

  it('says it is not ready to a caller that would give up, gives the same result later, and renders once', async () => {
    vi.useFakeTimers()
    let finish
    const { call, asked, project } = setup([...track('a'), midi('a')], { render: () => new Promise(resolve => { finish = resolve }), patienceMs: 1000 })
    const first = call({})
    await vi.advanceTimersByTimeAsync(1001)
    expect(await first).toMatchObject({ ok: true, pending: true, percent: 0 })
    expect((await call({ sectionBars: 2 })).error).toMatch('still being checked')
    const second = call({})
    finish()
    await vi.advanceTimersByTimeAsync(1)
    expect((await second).parts).toHaveLength(1)
    expect((await call({})).parts).toHaveLength(1)
    expect(asked).toHaveLength(1)
    project.apply([{ op: 'addTrack', id: 'z' }])
    const third = call({})
    await vi.advanceTimersByTimeAsync(1)
    finish()
    await third
    expect(asked, 'a changed song is checked anew').toHaveLength(2)
  })

  it('tries again after a render that failed', async () => {
    let failing = true
    const { call } = setup([...track('a'), midi('a')], { render: async () => { if (failing) throw new Error('no memory') } })
    expect(await call({})).toMatchObject({ ok: false, error: 'no memory' })
    failing = false
    expect((await call({})).ok).toBe(true)
  })
})

describe('the sections of a song', () => {
  const layoutOf = (ops, sectionBars) => {
    const project = new Project()
    project.apply([...track('a'), midi('a'), ...ops])
    return songLayout(project, beat => beat / 2, sectionBars)
  }
  it('are its regions in order, to the nearest bar line, or equal lengths', () => {
    const { sections, bars, endSeconds } = layoutOf([
      { op: 'addRegion', startBeat: 16, lengthBeats: 24, label: 'Chorus' }, { op: 'addRegion', startBeat: 0.1, lengthBeats: 16, label: null }])
    expect(sections).toEqual([{ name: 'Region 1', fromBar: 1, bars: 4 }, { name: 'Chorus', fromBar: 5, bars: 6 }])
    expect([bars.length, endSeconds, bars[1]]).toEqual([10, 20, { seconds: 2, beats: 4 }])
    expect(layoutOf([], 3).sections).toEqual([{ name: 'Bars 1 to 3', fromBar: 1, bars: 3 }, { name: 'Bars 4 to 6', fromBar: 4, bars: 3 }, { name: 'Bars 7 to 8', fromBar: 7, bars: 2 }])
    expect(layoutOf([]).sections).toEqual([])
  })
})
