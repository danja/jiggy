// tests/model/SongBlocks.test.js
import { describe, it, expect } from 'vitest'
import { Project } from '../../src/model/Project.js'
import { readBlocks, nextLetter, endOf } from '../../src/model/SongBlocks.js'

/** `song('A:36 B:38')`: blocks of eight beats, each with one note. */
function song (row, { change = [] } = {}) {
  const project = new Project()
  project.apply([{ op: 'addTrack', id: 'drums' }, ...row.split(' ').flatMap((block, i) => {
    const [label, pitch] = block.split(':')
    return [
      { op: 'addRegion', id: `r${i}`, startBeat: i * 8, lengthBeats: 8, label: label || null },
      ...(pitch ? [{ op: 'addClip', id: `c${i}`, track: 'drums', kind: 'midi', startBeat: i * 8, lengthBeats: 8, notes: [{ startBeat: 0, lengthBeats: 1, pitch: Number(pitch), velocity: 90 }] }] : [])
    ]
  }), ...change])
  return project
}
const row = project => readBlocks(project)?.map(b => b.letter).join('') ?? null

describe('a song as a row of blocks', () => {
  it('is read from the regions and the notes in them', () => {
    const blocks = readBlocks(song('A:36 A:36 B:38 A:36'))
    expect(blocks.map(b => b.letter)).toEqual(['A', 'A', 'B', 'A'])
    expect(blocks[0].same).toEqual(['r0', 'r1', 'r3'])
    expect(blocks[2].same).toEqual(['r2'])
  })

  it('gives a letter of its own to a block that has a name and not its notes, and to one with no name', () => {
    expect(row(song('A:36 A:38 A:36 B:40'))).toBe('ACAB')
    expect(row(song(':36 :36 :38'))).toBe('AAB')
    // The same notes under two names are two blocks: the person called them two.
    expect(row(song('Verse:36 Chorus:36'))).toBe('VerseChorus')
    expect(row(song('A A:36'))).toBe('AB')
  })

  it('is the same block with other words sung over it, and with sums that are not exact', () => {
    const audio = { op: 'addClip', id: 'v', track: 'drums', kind: 'audio', source: 'urn:x', startBeat: 8, lengthBeats: 4 }
    expect(row(song('A:36 A:36', { change: [audio, { op: 'setClip', id: 'c1', startBeat: 8 + 1e-9 }] }))).toBe('AA')
    expect(row(song('A:36 A:36', { change: [{ op: 'setClip', id: 'c1', muted: true }] }))).toBe('AB')
  })

  it('is no row where the regions leave a gap, overlap, are not whole bars or are too long to draw', () => {
    const change = over => song('A:36 B:38', { change: [{ op: 'setRegion', id: 'r1', ...over }] })
    expect(row(change({}))).toBe('AB')
    for (const over of [{ startBeat: 9 }, { startBeat: 4 }, { lengthBeats: 7 }, { lengthBeats: 20 }]) expect(row(change(over)), JSON.stringify(over)).toBeNull()
    expect(readBlocks(new Project())).toBeNull()
    expect(row(song('A:36', { change: [{ op: 'setTransport', signaturePoints: [{ atBeat: 4, beatsPerBar: 3, beatUnit: 4 }] }] }))).toBeNull()
  })

  it('ends with its last block, or with what the studio put after it', () => {
    const plain = song('A:36 A:36')
    expect(endOf(plain, readBlocks(plain))).toBe(16)
    const more = song('A:36', { change: [{ op: 'addClip', track: 'drums', kind: 'midi', startBeat: 8, lengthBeats: 12, notes: [] }] })
    expect(endOf(more, readBlocks(more))).toBe(20)
  })

  it('has letters past Z', () => {
    const taken = new Set([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])
    expect([nextLetter(new Set()), nextLetter(new Set(['A', 'C'])), nextLetter(taken), nextLetter(taken.add('AA'))]).toEqual(['A', 'B', 'AA', 'AB'])
  })
})
