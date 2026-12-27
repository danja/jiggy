// tests/bin/song-check.test.js
//
// The song check as a command, which is how Valis and reaper-mcp call it: run on real files in a real process.
import { afterAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeWav } from '../../src/host/Wav.js'

const folder = mkdtempSync(join(tmpdir(), 'jiggy-song-check-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))
const RATE = 16000
const tone = (hz, level, rate = RATE) => {
  const samples = Float32Array.from({ length: 8 * rate }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / rate) * Math.exp(-(i % rate) / (rate / 2)))
  return encodeWav([samples, samples], rate, { float: true })
}
for (const [name, bytes] of Object.entries({ quiet: tone(1000, 0.01), loud: tone(1050, 0.4), low: tone(60, 0.4), other: tone(100, 0.1, 8000) })) writeFileSync(join(folder, `${name}.wav`), bytes)
writeFileSync(join(folder, 'broken.wav'), 'not sound')

const song = more => ({
  bars: Array.from({ length: 4 }, (_, i) => ({ seconds: 2 * i, beats: 4 })), endSeconds: 8, sections: [{ name: 'A', fromBar: 1, bars: 2 }, { name: 'B', fromBar: 3, bars: 2 }],
  parts: [{ name: 'quiet', audio: 'quiet.wav' }, { name: 'loud', audio: 'loud.wav', notes: [[0, 60], [2, 60], [4, 60], [6, 60], [8, 60], [10, 60], [12, 60], [14, 60]] }], ...more
})
function run (what) {
  writeFileSync(join(folder, 'song.json'), JSON.stringify(what))
  const made = spawnSync(process.execPath, ['bin/song-check.js', join(folder, 'song.json')], { encoding: 'utf8' })
  return { ...made, report: made.status === 0 ? JSON.parse(made.stdout) : null }
}

describe('bin/song-check.js', () => {
  it('prints the checks of a song made of files', () => {
    const { report, stderr } = run(song())
    expect(stderr).toBe('')
    expect(report.parts.map(p => [p.name, p.attacksFrom, p.attacksPerBeat])).toEqual([['quiet', 'sound', 0.5], ['loud', 'notes', 0.5]])
    expect(report.parts[0].masking.coveredPercent).toBeGreaterThan(90)
    expect(report.loudness).toMatchObject({ finished: false, truePeakDbTP: null })
    expect(report.hints.map(h => h.check)).toEqual(expect.arrayContaining(['contrast', 'masking']))
  })

  it('hears each part as it is in the mix, and each section at its level', () => {
    const plain = run(song()).report
    const [, loud] = song().parts
    const down = run(song({ parts: [song().parts[0], { ...loud, gain: [0.01, 0.01] }] })).report
    expect(down.parts[1].loudnessLufs).toBeCloseTo(plain.parts[1].loudnessLufs - 40, 0)
    expect(down.parts[0].masking.coveredPercent).toBe(0)
    const cut = run(song({ parts: [{ name: 'low', audio: 'low.wav', highpassHz: 500 }] })).report
    expect(cut.parts[0].loudnessLufs).toBeLessThan(run(song({ parts: [{ name: 'low', audio: 'low.wav' }] })).report.parts[0].loudnessLufs - 20)
    const [a, b] = song().sections
    expect(run(song({ sections: [a, { ...b, gainDb: -6 }] })).report.sections[1].change.loudnessLu).toBeCloseTo(-6, 0)
  })

  it('measures a finished mix with its peak', () => {
    const { report } = run(song({ mix: 'loud.wav' }))
    expect(report.loudness.finished).toBe(true)
    expect(report.loudness.truePeakDbTP).toBeCloseTo(-8, 0)
  })

  it('tests promises, keeps the report and compares a later one with it', () => {
    const promises = [{ part: 'loud', section: 'A', measure: 'attacksPerBeat', atMost: 0.3 }]
    const first = run(song({ promises, save: 'checks/v1.json' })).report
    expect(first.promises).toEqual([{ promise: 'loud in A: attacksPerBeat at most 0.3', status: 'broken', measured: 0.5 }])
    expect(JSON.parse(readFileSync(join(folder, 'checks/v1.json'), 'utf8'))).toEqual(first)
    const [quiet, loud] = song().parts
    const later = run(song({ promises, before: 'checks/v1.json', brief: true, parts: [quiet, { ...loud, notes: loud.notes.slice(4) }] })).report
    expect(later.promises[0].status).toBe('kept')
    expect(later.comparison.changes).toContainEqual({ where: 'loud in A', measure: 'attacksPerBeat', before: 0.5, now: 0 })
    expect(later).not.toHaveProperty('repetition')
    expect(run(song({ save: 'checks/v1.json' })).stderr).toContain('already a report at')
    expect(run(song({ before: 'checks/v1.json', sections: song().sections.map(s => ({ ...s, gainDb: 0 })) })).stderr).toContain("the parts at the sections' levels")
  })

  it('says what is wrong, on stderr, with a status of 1', () => {
    for (const [what, reason] of [
      [song({ parts: [] }), 'no parts'], [song({ tempo: 120 }), 'the song has tempo, which is not known'], [song({ sections: null }), 'sections is a list'],
      [song({ promises: [{ measure: 'joy', atLeast: 1 }] }), 'joy, which is not measured'], [song({ before: 'none.json' }), 'the earlier report could not be read'],
      [song({ parts: [{ name: 'x', audio: 'x.wav', pan: 1 }] }), 'part x has pan'], [song({ parts: [{ name: 'x', audio: 'missing.wav' }] }), 'missing.wav'],
      [song({ parts: [{ name: 'x', audio: 'broken.wav' }] }), 'broken.wav'], [song({ parts: [...song().parts, { name: 'other', audio: 'other.wav' }] }), 'other is at 8000 Hz']
    ]) {
      const { status, stdout, stderr } = run(what)
      expect([status, stdout], reason).toEqual([1, ''])
      expect(stderr).toContain(reason)
    }
  })
})
