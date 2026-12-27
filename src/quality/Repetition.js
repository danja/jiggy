// src/quality/Repetition.js
//
// What comes round again. Every bar of every part is given a number, the same one as an earlier bar of that part that it repeats, and 0 where the part is silent. From these come how
// many different bars a part has, the longest stretch that goes round and round, and which section brings back an earlier one.
import { BARK_BANDS } from './Hearing.js'
import { usualPower } from './Masking.js'

/**
 * Two bars are the same where their notes agree this far and their tone differs by no more than this. In two finished songs, bars with the same notes differed by up to 5 dB
 * for what rang on from the bar before, so more than that is another sound: a filter opened, or another instrument.
 */
const SAME_NOTES = 0.9
const SAME_TONE_DB = 6
/**
 * For a part whose notes are not known, how far the loudness in each band through the bar may differ, against how loud the two are. In the same songs with their notes hidden, bars
 * with the same notes were nearly all inside this, and bars with others outside it but for slow pads and drones, whose bars all sound alike.
 */
const SAME_SOUND = 0.25
const STEPS = 8
/** A bar with no notes this far under the part's usual level is an echo of what was there, and silent. */
const SILENT_DB = 25

const decibels = power => 10 * Math.log10(power)

/** The power in each band over each bar. */
function barTones ({ bands, frameSeconds }, layout) {
  const found = Array.from({ length: layout.count }, () => new Float64Array(BARK_BANDS))
  const frames = new Uint32Array(layout.count)
  for (let at = 0, frame = 0; at < bands.length; at += BARK_BANDS, frame++) {
    const seconds = frame * frameSeconds
    const bar = layout.barAtSeconds(seconds)
    if (bar < 0) continue
    // A window that reaches over a bar line hears the bar beyond it too, and would find a part already playing before it comes in.
    if (seconds - layout.startOf(bar) < frameSeconds || layout.startOf(bar + 1) - seconds < frameSeconds) continue
    frames[bar]++
    for (let b = 0; b < BARK_BANDS; b++) found[bar][b] += bands[at + b]
  }
  return found.map((tone, bar) => tone.map(power => power / Math.max(1, frames[bar])))
}

/** How loud each band seems in each of STEPS parts of each bar. A frame between two steps is shared between them, since bars do not fall on frames. */
function barPictures ({ quick, quickSeconds }, layout) {
  const found = Array.from({ length: layout.count }, () => new Float64Array(STEPS * BARK_BANDS))
  for (let frame = 0; frame * BARK_BANDS < quick.length; frame++) {
    const seconds = frame * quickSeconds
    const bar = layout.barAtSeconds(seconds)
    if (bar < 0) continue
    const start = layout.startOf(bar)
    const place = (seconds - start) / (layout.startOf(bar + 1) - start) * STEPS - 0.5
    const step = Math.floor(place)
    for (const [at, share] of [[step, step + 1 - place], [step + 1, place - step]]) {
      if (at < 0 || at >= STEPS) continue
      for (let b = 0; b < BARK_BANDS; b++) found[bar][at * BARK_BANDS + b] += share * quick[frame * BARK_BANDS + b]
    }
  }
  return found
}

/** 0 for the same picture and about 1.4 for two with nothing in common. */
function pictureDifference (a, b) {
  let apart = 0
  let all = 0
  for (let i = 0; i < a.length; i++) {
    apart += (a[i] - b[i]) ** 2
    all += a[i] ** 2 + b[i] ** 2
  }
  return all === 0 ? 0 : Math.sqrt(2 * apart / all)
}

/** The root mean square difference in dB of two lists of powers, over what is within 30 dB of the most in either. */
export function differenceDb (a, b) {
  const least = Math.max(...a, ...b) * 1e-3
  let sum = 0
  let count = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] < least && b[i] < least) continue
    sum += (decibels(Math.max(a[i], least)) - decibels(Math.max(b[i], least))) ** 2
    count++
  }
  return count === 0 ? 0 : Math.sqrt(sum / count)
}

function agreement (a, b) {
  if (a.size === 0 && b.size === 0) return 1
  let both = 0
  for (const note of a) if (b.has(note)) both++
  return both / (a.size + b.size - both)
}

/** The number of every bar of a part. `notes` is a set of `slot:pitch` for each bar, or null where only the sound is known. */
export function numberBars (sound, notes, layout) {
  const tones = barTones(sound, layout)
  const pictures = notes === null ? barPictures(sound, layout) : null
  const least = usualPower(sound) * 10 ** (-SILENT_DB / 10)
  const same = (i, j) => (notes === null
    ? pictureDifference(pictures[i], pictures[j]) <= SAME_SOUND
    : agreement(notes[i], notes[j]) >= SAME_NOTES && differenceDb(tones[i], tones[j]) <= SAME_TONE_DB)
  // The first bar of each kind.
  const kinds = []
  return tones.map((tone, i) => {
    if (Math.max(...tone) <= least && !(notes?.[i].size > 0)) return 0
    const like = kinds.findIndex(k => same(k, i))
    return like >= 0 ? like + 1 : kinds.push(i)
  })
}

/**
 * The longest stretch in which `rows` (the bar numbers of one part or of several) goes round unchanged at least twice, as `{ fromBar, bars, periodBars, times }`, bars counted
 * from 1. Null where nothing does. Silence is not a loop.
 */
export function longestLoop (rows) {
  const count = rows[0].length
  const same = (i, j) => rows.every(row => row[i] === row[j])
  const heard = i => rows.some(row => row[i] !== 0)
  let best = null
  for (let period = 1; period <= Math.min(16, Math.floor(count / 2)); period++) {
    let from = 0
    for (let i = period; i <= count; i++) {
      if (i < count && same(i, i - period)) continue
      const bars = i - from
      if (bars >= 2 * period && bars > (best?.bars ?? 0) && Array.from({ length: period }, (_, k) => from + k).some(heard)) {
        best = { fromBar: from + 1, bars, periodBars: period, times: Math.floor(bars / period) }
      }
      from = i - period + 1
    }
  }
  return best
}

/** How much of section `later` is what `earlier` had at the same place, from 0 to 1, over the parts and bars where either has sound. */
export function likeness (rows, earlier, later) {
  let same = 0
  let all = 0
  for (let bar = 0; bar < Math.max(earlier.to - earlier.from, later.to - later.from); bar++) {
    for (const row of rows) {
      const [a, b] = [earlier, later].map(s => (s.from + bar < s.to ? row[s.from + bar] : 0))
      if (a === 0 && b === 0) continue
      all++
      if (a === b) same++
    }
  }
  return all === 0 ? 0 : same / all
}
