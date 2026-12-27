// src/quality/Hearing.js
//
// The little of how hearing works that the song check needs: the 24 critical bands, how far a sound in one covers its neighbours, and how loud a level seems. It is the
// simple model of audio coding (Zwicker's Bark bands and a two slope spreading function), and not a full model of partial loudness: it knows nothing of what ears do with
// two sides, or of a sound covering what comes just after it.

/** Where each critical band starts, in Hz, and the end of the last. */
export const BARK_EDGES = Object.freeze([0, 100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400, 7700, 9500, 12000, 15500])
export const BARK_BANDS = BARK_EDGES.length - 1

/** A sound covers what is above it further than what is below: decibels lost for each band away. */
const UPWARD_DB = 10
const DOWNWARD_DB = 27
/** Something this far under what is spread over its band by the rest is taken as not heard. */
export const COVERED_DB = 6
/** Loudness grows as about this power of a sound's power. */
export const LOUDNESS_POWER = 0.23

const SPREAD = Float64Array.from({ length: BARK_BANDS * BARK_BANDS }, (_, i) => {
  const from = Math.floor(i / BARK_BANDS)
  const to = i % BARK_BANDS
  return 10 ** (-(to >= from ? (to - from) * UPWARD_DB : (from - to) * DOWNWARD_DB) / 10)
})

/** What the powers in the bands of `from`, at `offset`, amount to in each band once each has spread, into `into`. It adds up: the spread of a sum is the sum of the spreads. */
export function spread (from, offset, into) {
  into.fill(0)
  for (let a = 0; a < BARK_BANDS; a++) {
    const power = from[offset + a]
    if (power === 0) continue
    for (let b = 0; b < BARK_BANDS; b++) into[b] += power * SPREAD[a * BARK_BANDS + b]
  }
}

/** The band of each bin of a transform of `size` samples, or -1 above the last band. */
export function bandsOfBins (size, sampleRate) {
  return Int8Array.from({ length: size / 2 + 1 }, (_, bin) => {
    const hz = bin * sampleRate / size
    return hz >= BARK_EDGES[BARK_BANDS] ? -1 : BARK_EDGES.findLastIndex(edge => hz >= edge)
  })
}
