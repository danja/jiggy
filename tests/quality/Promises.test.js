// tests/quality/Promises.test.js
import { describe, expect, it } from 'vitest'
import { checkPromises, testPromises } from '../../src/quality/Promises.js'
import { beats, check } from './song.js'

/** Hits once in eight bars, off the beat, then twice a beat; a drum that rests in A. */
const report = check({
  bars: 16, finished: false, sections: [{ name: 'A', fromBar: 1, bars: 8 }, { name: 'B', fromBar: 9, bars: 8 }],
  parts: {
    hits: { bars: bar => (bar >= 8 ? beats(0, 0.5, 1, 1.5) : bar === 3 ? beats(0.5) : []), sound: { decay: 0.05, level: 0.2 } },
    drum: { bars: bar => (bar >= 8 ? beats(0, 1) : []), sound: { hz: 80 } }, hum: { bars: () => beats(0), sound: { hz: 300, level: 0.05 } }, hall: { bars: () => beats(0), sound: { hz: 500 }, derived: true }
  }
})
const test = promise => testPromises([promise], report)[0]

describe('a promise', () => {
  it('is kept or broken by one part in one section, with what was measured', () => {
    expect(test({ part: 'hits', section: 'A', measure: 'attacksPerBeat', atMost: 0.3 })).toEqual({ promise: 'hits in A: attacksPerBeat at most 0.3', status: 'kept', measured: 0.06 })
    expect(test({ part: 'hits', section: 'B', measure: 'attacksPerBeat', atMost: 0.3 })).toMatchObject({ status: 'broken', measured: 2 })
    expect(test({ part: 'hits', section: 'A', measure: 'offBeatPercent', atLeast: 100 })).toMatchObject({ status: 'kept', measured: 100 })
    expect(test({ part: 'hits', section: 'B', measure: 'offBeatPercent', atLeast: 60 })).toMatchObject({ status: 'broken', measured: 50 })
    expect(test({ part: 'hits', section: 'B', measure: 'attacksPerBeat', atLeast: 2, atMost: 2 })).toMatchObject({ promise: 'hits in B: attacksPerBeat at least 2 and at most 2', status: 'kept' })
  })

  it('is about a section, a part or the song, or how much more there is than in another section', () => {
    expect(test({ section: 'A', measure: 'partsPlaying', atMost: 2 })).toMatchObject({ status: 'kept', measured: 2 })
    expect(test({ part: 'drum', measure: 'barsPlayed', atLeast: 9 })).toMatchObject({ promise: 'drum: barsPlayed at least 9', status: 'broken', measured: 8 })
    expect(test({ measure: 'seconds', atLeast: 20, atMost: 30 })).toMatchObject({ promise: 'the song: seconds at least 20 and at most 30', status: 'kept', measured: 24 })
    expect(test({ section: 'B', than: 'A', measure: 'loudnessLufs', atLeast: 3 })).toMatchObject({ promise: 'B: loudnessLufs at least 3 more than in A', status: 'kept' })
    expect(test({ section: 'A', than: 'B', measure: 'loudnessLufs', atLeast: 3 }).status).toBe('broken')
  })

  it('counts a part that rests as no attacks, and does not pass what could not be measured', () => {
    expect(test({ part: 'drum', section: 'A', measure: 'attacksPerBeat', atMost: 0 })).toMatchObject({ status: 'kept', measured: 0 })
    for (const [promise, reason] of [
      [{ part: 'drum', section: 'A', measure: 'loudnessLufs', atMost: 0 }, 'drum in A is silent'], [{ part: 'drum', section: 'A', measure: 'offBeatPercent', atMost: 100 }, 'drum in A plays nothing'],
      [{ measure: 'truePeakDbTP', atMost: 0 }, 'finished mix'], [{ part: 'flute', measure: 'barsPlayed', atMost: 9 }, 'no part flute'], [{ part: 'hall', measure: 'loudnessLufs', atMost: 0 }, 'hall is a return'],
      [{ section: 'C', measure: 'attacksPerBeat', atMost: 9 }, 'no section C'], [{ section: 'A', than: 'C', measure: 'attacksPerBeat', atMost: 9 }, 'no section C']
    ]) {
      const { status, reason: given } = test(promise)
      expect([status, given.includes(reason) || given], reason).toEqual(['not measured', true])
    }
  })

  it('does not choose between two sections of one name', () => {
    const twice = { ...report, sections: report.sections.map(s => ({ ...s, name: 'A' })) }
    expect(testPromises([{ section: 'A', measure: 'attacksPerBeat', atMost: 9 }], twice)[0].reason).toMatch(/more than one/)
  })

  it('is refused where it could not be tested', () => {
    for (const [promise, reason] of [
      [{ measure: 'attacks', atMost: 1 }, /attacks, which is not measured for a song. It may be loudnessLufs/], [{ section: 'A', measure: 'coveredPercent', atMost: 1 }, /not measured for a section/],
      [{ measure: 'seconds' }, /neither atLeast nor atMost/], [{ measure: 'seconds', atMost: '3' }, /not a number/], [{ measure: 'seconds', atLeast: 3, atMost: 2 }, /cannot be kept/],
      [{ measure: 'seconds', atMost: 3, bar: 1 }, /bar, which is not known/], [{ measure: 'seconds', atMost: 3, than: 'A' }, /no section of its own/]
    ]) expect(() => checkPromises([promise])).toThrow(reason)
    expect(() => checkPromises({})).toThrow(/a list/)
  })
})
