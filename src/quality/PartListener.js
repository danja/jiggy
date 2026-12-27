// src/quality/PartListener.js
//
// Listens to one signal of a song from start to end, a piece at a time, and keeps what the song check needs of it and none of the sound: its power in each critical band
// some 23 times a second, its K-weighted energy ten times a second, its true peak, and where sounds begin in it. A song of any length and any number of parts is measured
// this way in little memory, whether it comes from a render (web/app/SongCheck.js) or from files (bin/song-check.js).
import { fft } from '../engine/Fft.js'
import { Loudness } from '../engine/Loudness.js'
import { BARK_BANDS, LOUDNESS_POWER, bandsOfBins } from './Hearing.js'

/** How long a window is, about, in seconds: long enough to tell bands apart, and short enough to say where a sound begins. */
const WINDOW_SECONDS = 0.085
const ATTACK_WINDOW_SECONDS = 0.021
const windowFor = (seconds, sampleRate) => 2 ** Math.round(Math.log2(seconds * sampleRate))

const hann = size => Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size))

/** Transforms of the two sides, overlapping by half, the first centred on the first sample. `onFrame(re, im)` has the left side in `re` and the right in `im`. */
class Frames {
  constructor (size, onFrame) {
    this.size = size
    this.onFrame = onFrame
    this.window = hann(size)
    this.left = new Float64Array(size)
    this.right = new Float64Array(size)
    this.re = new Float64Array(size)
    this.im = new Float64Array(size)
    this.filled = size / 2
  }

  push (l, r) {
    this.left[this.filled] = l
    this.right[this.filled] = r
    if (++this.filled < this.size) return
    let loud = false
    for (let i = 0; i < this.size; i++) {
      this.re[i] = this.left[i] * this.window[i]
      this.im[i] = this.right[i] * this.window[i]
      loud ||= this.re[i] !== 0 || this.im[i] !== 0
    }
    if (loud) fft(this.re, this.im)
    this.onFrame(this.re, this.im)
    this.left.copyWithin(0, this.size / 2)
    this.right.copyWithin(0, this.size / 2)
    this.filled = this.size / 2
  }
}

/** Two real signals in one transform: the powers of a bin and its mirror add up to those of both sides at that frequency. */
const powerAt = (re, im, bin) => {
  const mirror = (re.length - bin) % re.length
  return re[bin] * re[bin] + im[bin] * im[bin] + (mirror === bin ? 0 : re[mirror] * re[mirror] + im[mirror] * im[mirror])
}

export class PartListener {
  /** `attacks`: find where sounds begin, for a part whose notes are not known. `truePeak`: measure it, for a mix. */
  constructor (sampleRate, { attacks = false, truePeak = false } = {}) {
    this.sampleRate = sampleRate
    this.frames = 0
    this.nonFinite = 0
    this.loudness = new Loudness(sampleRate, { truePeak })
    this.energies = []
    this.bands = []
    const size = windowFor(WINDOW_SECONDS, sampleRate)
    const bandOf = bandsOfBins(size, sampleRate)
    // So that the bands add up to the mean square of the two sides together.
    const scale = 1 / (size * hann(size).reduce((sum, w) => sum + w * w, 0))
    this.slow = new Frames(size, (re, im) => {
      const powers = new Float64Array(BARK_BANDS)
      for (let bin = 0; bin < bandOf.length; bin++) if (bandOf[bin] >= 0) powers[bandOf[bin]] += powerAt(re, im, bin) * scale
      for (const power of powers) this.bands.push(power)
    })
    this.quick = attacks ? [] : null
    if (attacks) {
      const quickSize = windowFor(ATTACK_WINDOW_SECONDS, sampleRate)
      const quickBandOf = bandsOfBins(quickSize, sampleRate)
      const powers = new Float64Array(BARK_BANDS)
      this.fast = new Frames(quickSize, (re, im) => {
        powers.fill(0)
        for (let bin = 1; bin < quickBandOf.length; bin++) if (quickBandOf[bin] >= 0) powers[quickBandOf[bin]] += powerAt(re, im, bin)
        for (const power of powers) this.quick.push(power ** LOUDNESS_POWER)
      })
    }
  }

  /** The next samples of each side, of one length. */
  push (left, right) {
    const { loudness } = this
    for (let i = 0; i < left.length; i++) {
      let l = left[i]
      let r = right[i]
      if (!Number.isFinite(l) || !Number.isFinite(r)) { this.nonFinite++; l = 0; r = 0 }
      loudness.process(l, r)
      if (loudness.inBlock === 0) this.energies.push(loudness.meanOfLast(1))
      this.slow.push(l, r)
      this.fast?.push(l, r)
    }
    this.frames += left.length
  }

  /** What was heard. Nothing may be pushed after it. */
  finish () {
    for (let i = 0; i < this.slow.size / 2; i++) this.slow.push(0, 0)
    for (let i = 0; this.fast && i < this.fast.size / 2; i++) this.fast.push(0, 0)
    return {
      sampleRate: this.sampleRate,
      seconds: this.frames / this.sampleRate,
      nonFinite: this.nonFinite,
      /** Zero where it was not measured. */
      truePeak: this.loudness.truePeak,
      /** Mean K-weighted energy of each tenth of a second, both sides added. */
      energies: Float64Array.from(this.energies),
      energySeconds: this.loudness.blockFrames / this.sampleRate,
      /** Power in each band of each frame, in a row. Frame n is centred on n * frameSeconds. */
      bands: Float32Array.from(this.bands),
      frameSeconds: this.slow.size / 2 / this.sampleRate,
      /** Where notes are not known: how loud each band seems, some hundred times a second, and where sounds begin. */
      quick: this.quick && Float32Array.from(this.quick),
      quickSeconds: this.quick && this.fast.size / 2 / this.sampleRate,
      attackSeconds: this.quick && attacksIn(this.quick, this.fast.size / 2 / this.sampleRate)
    }
  }
}

/** How much louder all bands together get in two frames, against how loud the part usually is, for a sound to begin there, and how far that stands above what is round it. */
const LEAST_RISE = 0.2
const STANDS_OUT = 1.5
/** No two beginnings are nearer than this, in seconds. */
const APART = 0.06

/**
 * Where sounds begin, in seconds, from how loud each band seems in each frame of `step` seconds. Held against the notes of ten parts of two finished songs, it found nine in
 * ten or more of what is struck, plucked or bowed. An echo is a beginning to it, and a slow swell is none, so a pad has fewer than its notes.
 */
export function attacksIn (loud, step) {
  const frames = loud.length / BARK_BANDS
  const totals = Array.from({ length: frames }, (_, f) => { let sum = 0; for (let b = 0; b < BARK_BANDS; b++) sum += loud[f * BARK_BANDS + b]; return sum })
  const sounding = totals.filter(t => t > 0).sort((a, b) => a - b)
  if (sounding.length === 0) return []
  const usual = sounding[Math.floor(0.9 * (sounding.length - 1))]
  const rises = totals.map((_, f) => {
    let rise = 0
    for (let b = 0; b < BARK_BANDS; b++) rise += Math.max(0, loud[f * BARK_BANDS + b] - (f >= 2 ? loud[(f - 2) * BARK_BANDS + b] : 0))
    return rise / usual
  })
  const near = Math.round(0.1 / step)
  const found = []
  for (let i = 0; i < frames; i++) {
    if (rises[i] < LEAST_RISE) continue
    let sum = 0
    let count = 0
    let highest = true
    for (let j = Math.max(0, i - near); j <= Math.min(frames - 1, i + near); j++) {
      sum += rises[j]
      count++
      if (Math.abs(j - i) <= 3 && (rises[j] > rises[i] || (rises[j] === rises[i] && j < i))) highest = false
    }
    if (!highest || rises[i] < STANDS_OUT * sum / count) continue
    if (found.length > 0 && i * step - found.at(-1) < APART) continue
    found.push(i * step)
  }
  return found
}
