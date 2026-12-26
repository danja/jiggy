// tests/model/StepPattern.test.js
import { describe, it, expect } from 'vitest'
import { stepsOf, toggleStep, stepAt } from '../../src/model/StepPattern.js'
import { PARTS } from '../../src/model/SongParts.js'

const layoutOf = name => PARTS.find(p => p.name === name).layout({ root: 0, scale: 'major' })
const layout = layoutOf('Drums')

const note = (startBeat, pitch, over) => ({ startBeat, lengthBeats: 0.1, pitch, velocity: 77, ...over })
const clip = (notes, over) => ({ id: 'c', kind: 'midi', startBeat: 0, lengthBeats: 32, loopBeats: 8, notes, ...over })
const read = c => stepsOf(c, { beatsPerBar: 4, layout })

describe('a beat as steps', () => {
  it('has the drums on their steps in half beats, and counts what is not on one', () => {
    const { on, ...rest } = read(clip([note(0, 36), note(0.5, 42), note(4, 38), note(1.03, 40), note(2, 53), note(9, 36)]))
    expect([...on].sort()).toEqual(['0:0', '1:8', '3:1'])
    // The late snare and the clave. The kick after the loop never plays.
    expect(rest).toEqual({ bars: 2, stepsPerBar: 8, step: 0.5, others: 2 })
  })

  it('has quarter beats only where a drum it draws is on one', () => {
    expect(read(clip([note(0.75, 42)]))).toMatchObject({ stepsPerBar: 16, step: 0.25, others: 0 })
    expect(read(clip([note(0.75, 53)]))).toMatchObject({ stepsPerBar: 8, others: 1 })
  })

  it('is all of a clip that does not repeat, and nothing where it is not one to four whole bars, or is locked, or is sound', () => {
    expect(read(clip([], { loopBeats: undefined, lengthBeats: 16 })).bars).toBe(4)
    for (const over of [{ loopBeats: 6 }, { loopBeats: 20 }, { locked: true }, { kind: 'audio' }]) expect(read(clip([], over))).toBeNull()
    expect(stepsOf(clip([], { loopBeats: 6 }), { beatsPerBar: 3, layout })).toMatchObject({ bars: 2, stepsPerBar: 6 })
  })

  it('puts a note in and takes it out, leaving every other as it was', () => {
    const others = [note(0, 36), note(1.03, 40), note(2, 53, { chance: 0.5 })]
    const more = toggleStep(clip(others), { column: 1, step: 2, beats: 0.5, layout })
    expect(more).toEqual([...others, { startBeat: 1, lengthBeats: 0.25, pitch: 40, velocity: 100 }])
    expect(toggleStep(clip(more), { column: 1, step: 2, beats: 0.5, layout })).toEqual(others)
    // Either of the pitches that are one drum.
    expect(toggleStep(clip([note(1, 38), note(1, 40)]), { column: 1, step: 2, beats: 0.5, layout })).toEqual([])
  })

  it('knows which step sounds, round and round, and none outside the clip', () => {
    const c = clip([], { startBeat: 4, lengthBeats: 12 })
    expect([4, 4.49, 4.5, 12, 15.9, 3.9, 16].map(beat => stepAt(c, beat, 0.5))).toEqual([0, 0, 1, 0, 7, null, null])
  })

  it('reads a chord only where all of its notes are, and has one at a time, each until the next', () => {
    const chords = layoutOf('Chords')
    const c = [48, 52, 55].map(p => note(0, p, { lengthBeats: 4 }))
    const readChords = n => stepsOf(clip(n), { beatsPerBar: 4, layout: chords })
    expect(readChords([...c, note(4, 48), note(4, 52)])).toMatchObject({ step: 1, on: new Set(['0:0']), others: 2 })
    const and = toggleStep(clip(c), { column: 3, step: 2, beats: 1, layout: chords })
    expect(and.map(n => [n.startBeat, n.lengthBeats, n.pitch])).toEqual([[0, 2, 48], [0, 2, 52], [0, 2, 55], [2, 4, 55], [2, 4, 59], [2, 4, 62]])
    const instead = toggleStep(clip(and), { column: 4, step: 0, beats: 1, layout: chords })
    expect([...readChords(instead).on].sort()).toEqual(['3:2', '4:0'])
    expect(instead.find(n => n.startBeat === 0).lengthBeats).toBe(2)
    expect(toggleStep(clip(and), { column: 3, step: 2, beats: 1, layout: chords })).toHaveLength(3)
  })
})
