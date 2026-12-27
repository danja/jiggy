// tests/quality/SongCheck.test.js
import { describe, expect, it } from 'vitest'
import { checkSong, integratedLoudness, loudnessRange } from '../../src/quality/SongCheck.js'
import { Loudness } from '../../src/engine/Loudness.js'
import { beats, check, listenTo, play, RATE } from './song.js'

const sections = (...lengths) => lengths.map((bars, i) => ({ name: 'ABCDEFG'[i], bars, fromBar: 1 + lengths.slice(0, i).reduce((a, b) => a + b, 0) }))
const hints = (report, which) => report.hints.filter(h => h.check === which).map(h => h.message)
const steady = { bars: () => beats(0, 1), sound: { hz: 440 } }

describe('loudness', () => {
  it('is the integrated loudness that the meter gives, from tenths of a second', () => {
    const samples = play(beats(0, 3, 4, 20, 21), 8, { hz: 1000, level: 0.5 })
    const meter = new Loudness(RATE)
    for (const s of samples) meter.process(s, s)
    expect(integratedLoudness(listenTo(samples).energies)).toBeCloseTo(meter.integrated(), 1)
    expect(integratedLoudness(new Float64Array(20))).toBeNull()
  })

  it('has the range of EBU Tech 3342: ten LU between two halves ten apart, and none in a steady tone', () => {
    // Its minimum requirements, 3342 table 1 case 1: 20 s at -20 LUFS and 20 s at -30.
    const energy = lufs => 10 ** ((lufs + 0.691) / 10)
    expect(loudnessRange([...Array(200).fill(energy(-20)), ...Array(200).fill(energy(-30))])).toBeCloseTo(10, 0)
    expect(loudnessRange(Array(200).fill(energy(-20)))).toBeCloseTo(0, 5)
    expect(loudnessRange(Array(20).fill(energy(-20)))).toBeNull()
  })

  it('warns of a peak only in a finished mix, and of a silent part', () => {
    const loud = { a: { bars: () => beats(0, 1), sound: { hz: 440, level: 0.99 } }, b: { bars: () => [], sound: { hz: 100 } } }
    const whole = check({ bars: 4, parts: loud })
    expect(whole.loudness.truePeakDbTP).toBeGreaterThan(-1)
    expect(hints(whole, 'loudness').join()).toMatch(/true peak.*b is silent/s)
    const added = check({ bars: 4, parts: loud, finished: false })
    expect([added.loudness.truePeakDbTP, hints(added, 'loudness').length]).toEqual([null, 1])
  })
})

describe('contrast between sections', () => {
  it('says that a join is flat where nothing differs, and not where any one thing does', () => {
    const flat = parts => hints(check({ bars: 16, sections: sections(8, 8), parts }), 'contrast')
    expect(flat({ steady })[0]).toMatch(/^B is hardly different from A/)
    const differs = {
      louder: { bars: bar => beats(0, 1).map(n => ({ ...n, level: bar < 8 ? 0.05 : 0.1 })), sound: { hz: 440 } },
      busier: { bars: bar => (bar < 8 ? beats(0, 1) : beats(0, 0.5, 1, 1.5)), sound: { hz: 440, decay: 0.05 } },
      brighter: { bars: bar => beats(0, 1).map(n => ({ ...n, hz: bar < 8 ? 440 : 2000 })), sound: {} }
    }
    for (const [name, part] of Object.entries(differs)) expect(flat({ part }), name).toEqual([])
    expect(flat({ steady, enters: { bars: bar => (bar < 8 ? [] : beats(0)), sound: { hz: 445, level: 0.001 } } }), 'a part comes in').toEqual([])
  })

  it('gives the change in each, and who comes in and goes out', () => {
    const { sections: [, b, c] } = check({
      bars: 12, sections: sections(4, 4, 4),
      parts: { steady, hat: { bars: bar => (bar >= 4 && bar < 8 ? beats(0, 0.5, 1, 1.5) : []), sound: { level: 0.2, decay: 0.03 } } }
    })
    expect(b.change).toMatchObject({ from: 'A', attacksPerBeat: 1, comeIn: ['hat'], goOut: [] })
    expect(b.change.loudnessLu).toBeGreaterThan(0)
    expect(b.change.toneDb).toBeGreaterThan(5)
    expect([b.attacksPerBeat, b.offBeatPercent, b.parts]).toEqual([2, 50, ['steady', 'hat']])
    expect(c.change).toMatchObject({ attacksPerBeat: -1, goOut: ['hat'] })
  })

  it('does not count a last note that rings into the next section, but does count one held through it', () => {
    const ending = decay => check({
      bars: 8, sections: sections(4, 4), parts: { steady, bass: { bars: bar => (bar < 3 ? beats(0) : bar === 3 ? beats(1.5) : []), sound: { hz: 80, decay } } }
    })
    const [rings, held] = [ending(0.5), ending(5)]
    expect(rings.parts[1].barsPlayed).toBe(5)
    expect([rings.sections[1].parts, rings.sections[1].change.goOut]).toEqual([['steady'], ['bass']])
    expect(rings.parts[1].sections[1]).toEqual({ section: 'B', barsPlayed: 0, attacksPerBeat: 0 })
    expect(held.sections[1].parts).toEqual(['steady', 'bass'])
  })

  it('says so where there are no sections', () => {
    expect(hints(check({ bars: 4, parts: { steady } }), 'contrast')[0]).toMatch(/not two sections/)
  })
})

describe('rhythm', () => {
  it('counts what begins together once, and finds about as many in the sound as in the notes', () => {
    const part = known => ({ hit: { known, bars: () => [...beats(0, 0.5, 1), { startBeat: 0, pitch: 67 }], sound: { decay: 0.02, level: 0.3 } } })
    const [notes, sound] = [true, false].map(known => check({ bars: 8, parts: part(known) }).parts[0])
    expect([notes.attacksPerBeat, notes.offBeatPercent, notes.attacksFrom]).toEqual([1.5, 33, 'notes'])
    expect(sound.attacksFrom).toBe('sound')
    expect(sound.attacksPerBeat).toBeCloseTo(1.5, 1)
  })

  it('puts a note that is a little early in the bar it leads into', () => {
    const { parts: [part] } = check({ bars: 8, parts: { early: { bars: bar => beats(bar === 0 ? 0 : -0.03, 1), sound: { hz: 440 } } } })
    expect([part.attacksPerBeat, part.offBeatPercent, part.differentBars]).toEqual([1, 0, 1])
  })

  it('says that the sections are all as busy as each other', () => {
    expect(hints(check({ bars: 12, sections: sections(4, 4, 4), parts: { steady } }), 'density')[0]).toMatch(/about as busy/)
  })
})

describe('masking', () => {
  const tone = (hz, level) => ({ bars: () => beats(0, 1), sound: { hz, level, decay: 2 } })
  it('finds the part that is covered and names what covers it and where', () => {
    const report = check({ bars: 8, sections: sections(4, 4), parts: { quiet: tone(1000, 0.01), loud: tone(1050, 0.4) } })
    expect(report.parts[0].masking.coveredPercent).toBeGreaterThan(90)
    expect(report.parts[0].masking.by[0].part).toBe('loud')
    expect(report.parts[1].masking.coveredPercent).toBeLessThan(5)
    expect(hints(report, 'masking')).toEqual([expect.stringMatching(/^quiet is largely covered in A and B, by up to \d+%, mostly by loud \(mid\)\.$/)])
  })

  it('does not take sounds far apart, or as loud as each other, for covered', () => {
    for (const parts of [{ low: tone(100, 0.4), high: tone(4000, 0.01) }, { one: { bars: () => beats(0, 1), sound: { level: 0.1 } }, two: { bars: () => beats(0, 1), sound: { level: 0.1 } } }]) {
      expect(hints(check({ bars: 8, parts }), 'masking')).toEqual([])
    }
  })

  it('is one way: a low sound covers one above it further than a high sound one below', () => {
    const above = check({ bars: 4, parts: { quiet: tone(1400, 0.01), loud: tone(1000, 0.4) } }).parts[0].masking.coveredPercent
    const below = check({ bars: 4, parts: { quiet: tone(1000, 0.01), loud: tone(1400, 0.4) } }).parts[0].masking.coveredPercent
    expect(above).toBeGreaterThan(80)
    expect(below).toBeLessThan(20)
  })

  it('only counts what sounds together, and a return covers others and is not checked', () => {
    const turns = { quiet: { bars: bar => (bar % 2 ? beats(0) : []), sound: { hz: 1000, level: 0.01, decay: 0.05 } }, loud: { bars: bar => (bar % 2 ? [] : beats(0)), sound: { hz: 1000, level: 0.4, decay: 0.02 } } }
    expect(hints(check({ bars: 8, parts: turns }), 'masking')).toEqual([])
    const { parts } = check({ bars: 8, parts: { quiet: tone(1000, 0.01), room: { ...tone(1050, 0.4), derived: true } } })
    expect(parts[0].masking.by[0].part).toBe('room')
    expect(parts[1]).toMatchObject({ derived: true })
    expect(parts[1].masking).toBeUndefined()
  })
})

describe('repetition', () => {
  // A different bar for each number, all as loud as each other.
  const tune = numbers => ({ bars: bar => (numbers[bar] === 0 ? [] : [{ startBeat: 0, pitch: 60 + numbers[bar], hz: 400 }, { startBeat: 1, pitch: 60, hz: 400 }]), sound: { decay: 0.1 } })
  const loopOf = numbers => check({ bars: numbers.length, parts: { tune: tune(numbers) } }).parts[0].longestLoop

  it('finds the longest stretch that goes round, and how long its turn is', () => {
    expect(loopOf([1, 2, 3, 4, 5, 6])).toBeNull()
    expect(loopOf([9, 1, 2, 1, 2, 1, 2, 8])).toEqual({ fromBar: 2, bars: 6, periodBars: 2, times: 3 })
    expect(loopOf([5, 5, 5, 5])).toEqual({ fromBar: 1, bars: 4, periodBars: 1, times: 4 })
    expect(loopOf([1, 0, 0, 0, 0, 0, 2]), 'silence is no loop').toBeNull()
  })

  it('warns where nothing changes in any part, and not where one part does', () => {
    const round = tune(Array.from({ length: 20 }, (_, i) => i % 4 + 1))
    expect(hints(check({ bars: 20, parts: { round, steady } }), 'repetition')).toEqual(['Nothing at all changes from bar 1 for 20 bars: the same 4 bars 5 times.'])
    expect(hints(check({ bars: 20, parts: { round, moving: tune(Array.from({ length: 20 }, (_, i) => i + 1)) } }), 'repetition')).toEqual([])
  })

  it('knows a section that comes back, and says where none does', () => {
    const back = check({ bars: 16, sections: sections(4, 4, 4, 4), parts: { tune: tune([1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 9, 10, 11, 12]) } })
    expect(back.sections.map(s => s.likeEarlier)).toEqual([null, null, { section: 'A', percent: 100 }, null])
    expect(back.repetition.heardBeforePercent).toBe(25)
    expect(hints(back, 'repetition')).toEqual([])
    const never = check({ bars: 16, sections: sections(4, 4, 4, 4), parts: { tune: tune(Array.from({ length: 16 }, (_, i) => i + 1)) } })
    expect(hints(never, 'repetition')[0]).toMatch(/No section brings back/)
  })

  it('goes by the sound where the notes are not known, and hears the same notes with another sound as a change', () => {
    const part = (known, hz) => ({ part: { known, bars: bar => beats(0, 1).map(n => ({ ...n, hz: hz(bar) })), sound: { decay: 0.1 } } })
    for (const known of [true, false]) {
      expect(check({ bars: 8, parts: part(known, () => 400) }).parts[0].differentBars, String(known)).toBe(1)
      expect(check({ bars: 8, parts: part(known, bar => (bar < 4 ? 400 : 3000)) }).parts[0].differentBars, String(known)).toBe(2)
    }
  })
})

describe('what it refuses', () => {
  const sound = listenTo(new Float32Array(RATE), { attacks: true })
  const song = more => ({ bars: [{ seconds: 0, beats: 2 }, { seconds: 0.5, beats: 2 }], endSeconds: 1, sections: [], parts: [{ name: 'a', sound, notes: null }], mix: { sound, finished: true }, ...more })
  it('says what is wrong', () => {
    for (const [more, reason] of [
      [{ parts: [] }, 'at least one part'], [{ bars: [] }, 'at least one bar'], [{ endSeconds: 0.4 }, 'each bar starts after'], [{ sections: [{ name: 'x', fromBar: 2, bars: 2 }] }, 'section x is outside'],
      [{ parts: [{ name: 'a', sound }, { name: 'a', sound }] }, 'name of its own'], [{ mix: { sound: { ...sound, sampleRate: 1 }, finished: true } }, 'sample rate'],
      [{ parts: [{ name: 'a', sound: { ...sound, attackSeconds: null }, notes: null }] }, 'listened to for where']
    ]) expect(() => checkSong(song(more)), reason).toThrow(reason)
    expect(checkSong(song()).hints.map(h => h.message).join()).toContain('a is silent all through')
  })

  it('counts samples that are not numbers and measures the rest', () => {
    const samples = play(beats(0), 1, { hz: 440 })
    samples[100] = NaN
    const heard = listenTo(samples, { attacks: true })
    expect(heard.nonFinite).toBe(1)
    expect(integratedLoudness(heard.energies)).not.toBeNull()
  })
})
