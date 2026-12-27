// tests/quality/Compare.test.js
import { describe, expect, it } from 'vitest'
import { briefReport } from '../../src/quality/Brief.js'
import { compareReports } from '../../src/quality/Compare.js'
import { beats, check } from './song.js'

const song = ({ hits = beats(0), level = 0.1, sections = ['A', 'B'], more = {}, finished } = {}) => check({
  bars: 16, finished, sections: sections.map((name, i) => ({ name, fromBar: 1 + 8 * i, bars: 8 })),
  parts: { hum: { bars: () => beats(0, 1), sound: { hz: 300, level } }, hits: { bars: bar => (bar < 8 ? beats(0) : hits), sound: { decay: 0.05, level: 0.1 } }, ...more }
})
const before = song()

describe('two reports compared', () => {
  it('says outright that nothing changed', () => {
    expect(compareReports(before, song())).toEqual({ unchanged: true })
    expect(compareReports(before, song({ level: 0.101 }))).toEqual({ unchanged: true })
  })

  it('names where a figure moved, with both figures, and the hints that went and came', () => {
    const { changes, hintsGone, hintsNew, added, removed } = compareReports(before, song({ hits: beats(0, 0.5, 1, 1.5) }))
    expect(changes).toContainEqual({ where: 'hits in B', measure: 'attacksPerBeat', before: 0.5, now: 2 })
    expect(changes).toContainEqual({ where: 'B', measure: 'attacksPerBeat', before: 1, now: 2 })
    expect(changes.filter(c => /\bA\b/.test(c.where))).toEqual([])
    expect([hintsGone.join(), hintsNew.join(), added, removed]).toEqual([expect.stringMatching(/B is hardly different from A/), '', [], []])
    expect(compareReports(song({ hits: beats(0, 0.5, 1, 1.5) }), before).hintsNew.join()).toMatch(/B is hardly different/)
  })

  it('knows a hint again when only its figures have moved', () => {
    const [loud, louder] = [1.2, 1.6].map(level => song({ level }))
    const covered = percent => ({ ...before, hints: [{ check: 'masking', part: 'hum', sections: ['A'], message: `hum is largely covered in A, by up to ${percent}%, mostly by hits.` }] })
    for (const [one, two] of [[loud, louder], [covered(60), covered(75)]]) {
      expect(one.hints.map(h => h.message)).not.toEqual(two.hints.map(h => h.message))
      const { hintsGone = [], hintsNew = [] } = compareReports(one, two)
      expect([hintsGone, hintsNew]).toEqual([[], []])
    }
  })

  it('names a part or section that is only in one of them', () => {
    const { added, removed } = compareReports(before, song({ sections: ['A', 'End'], more: { bell: { bars: () => beats(0), sound: { hz: 2000 } } } }))
    expect([added, removed]).toEqual([['section End', 'part bell'], ['section B']])
  })

  it('tells sections that share a name apart', () => {
    const { changes } = compareReports(song({ sections: ['A', 'A'] }), song({ sections: ['A', 'A'], hits: beats(0, 0.5) }))
    expect(changes.map(c => c.where)).toContain('hits in A (2)')
    expect(changes.map(c => c.where)).not.toContain('hits in A')
  })

  it('refuses what is not a report, and a mix against its parts', () => {
    expect(() => compareReports({ sections: [] }, before)).toThrow(/has no loudness/)
    expect(() => compareReports(before, song({ finished: false }))).toThrow(/measured a finished mix and this one the parts added up/)
  })
})

describe('a brief report', () => {
  it('starts with what was asked for, and says how many changes it left out', () => {
    const change = { where: 'A', measure: 'loudnessLufs', before: 0, now: 1 }
    const brief = briefReport({ ...before, promises: [], comparison: { changes: Array(35).fill(change) } })
    expect(Object.keys(brief).slice(0, 3)).toEqual(['promises', 'comparison', 'hints'])
    expect([brief.comparison.changes.length, brief.comparison.smallerChangesLeftOut]).toEqual([30, 5])
    expect(brief.parts[1]).toEqual({ name: 'hits', loudnessLufs: before.parts[1].loudnessLufs, barsPlayed: 16, attacksPerBeat: 0.5, offBeatPercent: 0, coveredPercent: before.parts[1].masking.coveredPercent })
    expect(briefReport(before)).not.toHaveProperty('comparison')
  })
})
