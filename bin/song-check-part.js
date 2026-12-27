// bin/song-check-part.js
//
// Listens to one WAV of a song for bin/song-check.js, in a thread of its own, since the parts of a song have nothing to do with each other and are long.
import { readFile } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'
import { decodeWav } from '../src/host/Wav.js'
import { PartListener } from '../src/quality/PartListener.js'

const PIECE = 1 << 16

/** A Butterworth high-pass of the second order, for one side. */
function highPass (hz, sampleRate) {
  const k = Math.tan(Math.PI * hz / sampleRate)
  const a0 = 1 + Math.SQRT2 * k + k * k
  const [b0, b1, a1, a2] = [1 / a0, -2 / a0, 2 * (k * k - 1) / a0, (1 - Math.SQRT2 * k + k * k) / a0]
  let z1 = 0
  let z2 = 0
  return samples => {
    for (let i = 0; i < samples.length; i++) {
      // One bad sample would stay in the filter for ever. The listener counts it.
      if (!Number.isFinite(samples[i])) continue
      const x = samples[i]
      const y = b0 * x + z1
      z1 = b1 * x - a1 * y + z2
      z2 = b0 * x - a2 * y
      samples[i] = y
    }
  }
}

const scale = (samples, gain) => { if (gain !== 1) for (let i = 0; i < samples.length; i++) samples[i] *= gain }

const { file, endSeconds, gain: [gainLeft, gainRight], highpassHz, keep, ...listening } = workerData
const wav = decodeWav(await readFile(file))
const { sampleRate } = wav
const filters = highpassHz > 0 ? [highPass(highpassHz, sampleRate), highPass(highpassHz, sampleRate)] : []
const listener = new PartListener(sampleRate, listening)
const frames = Math.min(wav.frames, Math.ceil(endSeconds * sampleRate))
const kept = keep ? [new Float32Array(frames), new Float32Array(frames)] : null
for (let at = 0; at < frames; at += PIECE) {
  const left = new Float32Array(Math.min(PIECE, frames - at))
  const right = new Float32Array(left.length)
  wav.sides(at, left, right)
  filters[0]?.(left)
  filters[1]?.(right)
  scale(left, gainLeft)
  scale(right, gainRight)
  listener.push(left, right)
  kept?.[0].set(left, at)
  kept?.[1].set(right, at)
}
parentPort.postMessage({ sound: listener.finish(), kept }, kept?.map(k => k.buffer))
