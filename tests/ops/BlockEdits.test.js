// tests/ops/BlockEdits.test.js
import { describe, it, expect } from 'vitest'
import { Project } from '../../src/model/Project.js'
import { OpDispatcher } from '../../src/ops/OpDispatcher.js'
import { readBlocks } from '../../src/model/SongBlocks.js'
import { copyBlock, moveBlock, removeBlock } from '../../src/ops/BlockEdits.js'

const note = pitch => ({ startBeat: 0, lengthBeats: 1, pitch, velocity: 90 })
/** Blocks named by `row`, of eight beats, but C of four. A has 36 on the drums, B 38, and B has the only bass. */
function song (row = 'AB', extra = []) {
  const project = new Project()
  const d = new OpDispatcher({ project, engine: null })
  let at = 0
  const changes = [...row].flatMap((label, i) => {
    const lengthBeats = label === 'C' ? 4 : 8
    const startBeat = at
    at += lengthBeats
    const clip = (track, pitch) => ({ op: 'addClip', id: `${track}${i}`, track, kind: 'midi', startBeat, lengthBeats, notes: [note(pitch)] })
    return [{ op: 'addRegion', id: `r${i}`, startBeat, lengthBeats, label }, clip('drums', { A: 36, B: 38, C: 40 }[label]), ...(label === 'B' ? [clip('bass', 50)] : [])]
  })
  project.apply([{ op: 'addTrack', id: 'drums' }, { op: 'addTrack', id: 'bass' }, ...changes, { op: 'setTransport', loopStart: 0, loopEnd: at, loopEnabled: true }, ...extra])
  const now = () => d.project
  return {
    d,
    row: () => readBlocks(now()).map(b => b.letter).join(''),
    ids: () => readBlocks(now()).map(b => b.id),
    /** `at:pitch` for each note of a track. */
    notes: track => now().clips.filter(c => c.track === track && c.kind === 'midi').flatMap(c => c.notes.map(n => `${c.startBeat + n.startBeat}:${n.pitch}`)).sort((a, b) => parseFloat(a) - parseFloat(b)).join(' '),
    audio: () => now().clips.filter(c => c.kind === 'audio').map(c => [c.startBeat, c.lengthBeats, c.offsetSeconds]).sort((a, b) => a[0] - b[0]),
    end: () => now().transport.loopEnd,
    all: () => JSON.stringify([now().clips, readBlocks(now()), now().markers, now().transport]),
    edit: fn => d.grouped(async g => fn(g), { label: 'x' })
  }
}

describe('the blocks of a song', () => {
  it('play again after themselves, with all their parts, and what comes after makes room', async () => {
    const s = song('ABA', [{ op: 'addMarker', id: 'm', atBeat: 16, label: 'here' }])
    const before = s.all()
    const made = await s.edit(d => copyBlock(d, 'r1'))
    expect(s.row()).toBe('ABBA')
    expect(s.ids()[2]).toBe(made)
    expect([s.notes('drums'), s.notes('bass'), s.end()]).toEqual(['0:36 8:38 16:38 24:36', '8:50 16:50', 32])
    expect(s.d.project.markers[0].atBeat).toBe(24)
    await s.d.undo()
    expect(s.all(), 'one step takes it all back').toBe(before)
  })

  it('are copied to be changed under a letter that nothing has', async () => {
    const s = song('AB')
    await s.edit(d => copyBlock(d, 'r0', { fresh: true }))
    expect([s.row(), s.notes('drums')]).toEqual(['ACB', '0:36 8:36 16:38'])
  })

  it('are taken out and the rest closes up, but never the last', async () => {
    const s = song('ABA')
    await s.edit(d => removeBlock(d, 'r1'))
    expect([s.row(), s.notes('drums'), s.notes('bass'), s.end()]).toEqual(['AA', '0:36 8:36', '', 16])
    await s.edit(d => removeBlock(d, 'r2'))
    await expect(s.edit(d => removeBlock(d, 'r0'))).rejects.toThrow('at least one block')
    expect(s.row()).toBe('A')
  })

  it('change places, whatever their lengths', async () => {
    const s = song('ACB')
    await s.edit(d => moveBlock(d, 'r1', -1))
    expect([s.row(), s.ids(), s.notes('drums')]).toEqual(['CAB', ['r1', 'r0', 'r2'], '0:40 4:36 12:38'])
    await s.edit(d => moveBlock(d, 'r1', 1))
    await s.edit(d => moveBlock(d, 'r1', 1))
    expect([s.row(), s.notes('drums'), s.notes('bass')]).toEqual(['ABC', '0:36 8:38 16:40', '8:50'])
    await expect(s.edit(d => moveBlock(d, 'r1', 1))).rejects.toThrow('no block on that side')
  })

  it('take their part of a recording along, cut where it runs over the edge', async () => {
    // Half a second to a beat: from beat 4 to 12, over the edge at 8.
    const sung = [{ op: 'addTrack', id: 'voice' }, { op: 'addClip', id: 'v', track: 'voice', kind: 'audio', source: 'urn:v', startBeat: 4, lengthBeats: 8, offsetSeconds: 0 }]
    const moved = song('AB', sung)
    await moved.edit(d => moveBlock(d, 'r0', 1))
    expect(moved.audio()).toEqual([[0, 4, 2], [12, 4, 0]])
    const again = song('AB', sung)
    await again.edit(d => copyBlock(d, 'r0'))
    expect(again.audio()).toEqual([[4, 4, 0], [12, 4, 0], [16, 4, 2]])
    const out = song('AB', sung)
    await out.edit(d => removeBlock(d, 'r0'))
    expect(out.audio()).toEqual([[0, 4, 2]])
  })

  it('keep the letter that was read for them', async () => {
    const s = song('AA', [{ op: 'setClipNotes', id: 'drums1', notes: [note(45)] }])
    expect(s.row()).toBe('AB')
    await s.edit(d => moveBlock(d, 'r1', -1))
    expect(s.row()).toBe('BA')
  })

  it('stay as they are where something is locked, and leave a loop that is off alone', async () => {
    const locked = song('AB', [{ op: 'setClip', id: 'drums1', locked: true }])
    const before = locked.all()
    for (const work of [d => copyBlock(d, 'r0'), d => moveBlock(d, 'r0', 1), d => removeBlock(d, 'r0')]) await expect(locked.edit(work)).rejects.toThrow('locked')
    expect(locked.all()).toBe(before)
    const off = song('AB', [{ op: 'setTransport', loopEnabled: false }])
    await off.edit(d => copyBlock(d, 'r0'))
    expect(off.d.project.transport).toMatchObject({ loopEnabled: false, loopEnd: 16 })
  })

  it('may be empty', async () => {
    const s = song('A', [{ op: 'removeClip', id: 'drums0' }])
    await s.edit(d => copyBlock(d, 'r0'))
    await s.edit(d => removeBlock(d, 'r0'))
    expect(s.d.project.regions).toHaveLength(1)
  })
})

describe('what comes round for now', () => {
  it('is not in the session', () => {
    const s = song('AB')
    const revision = s.d.revision
    s.d.setLoopNow({ start: 8, end: 16, enabled: true })
    expect(s.d.transport().loop).toEqual({ start: 8, end: 16, enabled: true })
    expect([s.d.revision, s.d.project.transport.loopStart]).toEqual([revision, 0])
    s.d.setLoopNow(null)
    expect(s.d.transport().loop).toEqual({ start: 0, end: 16, enabled: true })
  })
})
