// tests/quality/song.js
//
// Songs made of tones and noises, for the song check: what each part does in each bar is given, so what the check should say is known.
import { PartListener } from '../../src/quality/PartListener.js'
import { checkSong } from '../../src/quality/SongCheck.js'

export const RATE = 16000
/** Two beats a bar at 80 to the minute, so a bar is a second and a half. */
export const BAR = 1.5

/** A sound from the start of each note: `hz` a sine, or null for noise, falling away with `decay` seconds. */
export function play (notes, seconds, { hz = null, level = 0.1, decay = 0.4 } = {}) {
  const samples = new Float32Array(Math.round(seconds * RATE))
  let seed = 1
  const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1 }
  for (const { startBeat, hz: own = hz, level: loud = level } of notes) {
    const start = Math.round(startBeat * BAR / 2 * RATE)
    for (let i = 0; start + i < samples.length && i < 4 * decay * RATE; i++) {
      samples[start + i] += loud * Math.exp(-i / (decay * RATE)) * (own === null ? noise() : Math.sin(2 * Math.PI * own * i / RATE))
    }
  }
  return samples
}

export function listenTo (samples, options) {
  const listener = new PartListener(RATE, options)
  for (let at = 0; at < samples.length; at += 1000) listener.push(samples.subarray(at, at + 1000), samples.subarray(at, at + 1000))
  return listener.finish()
}

/** `parts` is `{ name: { bars: i => notes of bar i, with beats from its start, or none, sound, known, derived } }`. */
export function check ({ bars, sections = [], parts, finished = true }) {
  const seconds = bars * BAR
  const total = new Float32Array(Math.round(seconds * RATE))
  const made = Object.entries(parts).map(([name, { bars: at, sound, known = true, derived = false }]) => {
    const notes = Array.from({ length: bars }, (_, bar) => (at(bar) ?? []).map(n => ({ pitch: 60, ...n, startBeat: n.startBeat + 2 * bar }))).flat()
    const samples = play(notes, seconds, sound)
    samples.forEach((s, i) => { total[i] += s })
    return { name, derived, notes: known ? notes : null, sound: listenTo(samples, { attacks: !known }) }
  })
  return checkSong({
    bars: Array.from({ length: bars }, (_, i) => ({ seconds: i * BAR, beats: 2 })), endSeconds: seconds, sections, parts: made, mix: { sound: listenTo(total, { truePeak: true }), finished }
  })
}
export const beats = (...starts) => starts.map(startBeat => ({ startBeat }))
