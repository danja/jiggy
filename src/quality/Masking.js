// src/quality/Masking.js
//
// How much of each part is covered by the rest. In every frame and critical band where a part sounds, its power is held against what the other parts spread over that band
// (Hearing.js). What lies COVERED_DB or more under it is taken as not heard. A part's figure is the share of its own loudness that is covered, from 0 to 1.
import { BARK_BANDS, BARK_EDGES, COVERED_DB, LOUDNESS_POWER, spread } from './Hearing.js'
import { BANDS } from '../engine/AudioAnalysis.js'

/** A part counts where it is within this much of its own usual loudest band. Tails and leaks under that would be covered in any mix. */
const PRESENT_DB = 30
const NAMES = Object.keys(BANDS)
const GROUP = Uint8Array.from({ length: BARK_BANDS }, (_, band) => Object.values(BANDS).findLastIndex(hz => (BARK_EDGES[band] + BARK_EDGES[band + 1]) / 2 >= hz))

/** The power of a part's loudest band when it plays: high in the range it has, so that one click does not set it. */
export function usualPower ({ bands }) {
  const peaks = []
  for (let at = 0; at < bands.length; at += BARK_BANDS) {
    let peak = 0
    for (let b = 0; b < BARK_BANDS; b++) if (bands[at + b] > peak) peak = bands[at + b]
    if (peak > 0) peaks.push(peak)
  }
  if (peaks.length === 0) return 0
  peaks.sort((a, b) => a - b)
  const loudest = peaks[peaks.length - 1]
  const playing = peaks.filter(p => p > loudest * 1e-4)
  return playing[Math.floor(0.9 * (playing.length - 1))]
}

/**
 * `sounds` are what a PartListener made of each part. Returns `{ share(part, from, to) }`, which gives `{ covered, by, bands }` over bars `from` to `to`, or null where the
 * part does not sound: `covered` from 0 to 1, `by` the indices of the parts that cover it with the share each covers, most first, and `bands` how much of what sounds in
 * each named band is covered.
 */
export function measureMasking (sounds, layout) {
  const count = sounds.length
  const frames = Math.max(...sounds.map(s => s.bands.length / BARK_BANDS))
  const least = sounds.map(s => usualPower(s) * 10 ** (-PRESENT_DB / 10))
  const covering = 10 ** (-COVERED_DB / 10)
  const groups = NAMES.length
  // For each part, bar and group of bands: all of its loudness, and what is covered by each part.
  const width = groups * (count + 1)
  const sums = sounds.map(() => new Float64Array(layout.count * width))
  const spreads = sounds.map(() => new Float64Array(BARK_BANDS))
  const total = new Float64Array(BARK_BANDS)
  const { frameSeconds } = sounds[0]
  for (let frame = 0; frame < frames; frame++) {
    const bar = layout.barAtSeconds(frame * frameSeconds)
    if (bar < 0) continue
    const at = frame * BARK_BANDS
    total.fill(0)
    for (let p = 0; p < count; p++) {
      if (at >= sounds[p].bands.length) { spreads[p].fill(0); continue }
      spread(sounds[p].bands, at, spreads[p])
      for (let b = 0; b < BARK_BANDS; b++) total[b] += spreads[p][b]
    }
    for (let p = 0; p < count; p++) {
      const { bands } = sounds[p]
      if (at >= bands.length || least[p] === 0) continue
      for (let b = 0; b < BARK_BANDS; b++) {
        const power = bands[at + b]
        if (power < least[p]) continue
        const place = bar * width + GROUP[b] * (count + 1)
        const loudness = power ** LOUDNESS_POWER
        sums[p][place] += loudness
        if (power >= (total[b] - spreads[p][b]) * covering) continue
        let most = -1
        for (let q = 0; q < count; q++) if (q !== p && (most < 0 || spreads[q][b] > spreads[most][b])) most = q
        sums[p][place + 1 + most] += loudness
      }
    }
  }
  return {
    share (part, from, to) {
      let all = 0
      const by = new Float64Array(count)
      const own = new Float64Array(groups)
      const hidden = new Float64Array(groups)
      for (let bar = from; bar < to; bar++) {
        for (let g = 0; g < groups; g++) {
          const place = bar * width + g * (count + 1)
          own[g] += sums[part][place]
          for (let q = 0; q < count; q++) {
            by[q] += sums[part][place + 1 + q]
            hidden[g] += sums[part][place + 1 + q]
          }
        }
      }
      for (const value of own) all += value
      if (all === 0) return null
      return {
        covered: by.reduce((a, b) => a + b, 0) / all,
        by: [...by].map((value, index) => ({ part: index, share: value / all })).filter(b => b.share > 0).sort((a, b) => b.share - a.share),
        // Only bands that carry some of the part: all of nothing much is not worth saying.
        bands: Object.fromEntries(NAMES.map((name, g) => [name, own[g] / all]).filter(([, share]) => share >= 0.05).map(([name]) => [name, hidden[NAMES.indexOf(name)] / own[NAMES.indexOf(name)]]))
      }
    }
  }
}
