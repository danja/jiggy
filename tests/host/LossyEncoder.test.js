// tests/host/LossyEncoder.test.js
//
// What the encoders give, by the frames and pages of the file. That it sounds the same, and in the same place, takes a decoder: bin/check-export.js.
import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { encodeLossy } from '../../src/host/LossyEncoder.js'

const root = new URL('../../', import.meta.url)
const module = async type => WebAssembly.compile(await readFile(new URL(`web/encoders/${type}.wasm`, root)))
const tone = (frames, step) => Float32Array.from({ length: frames }, (_, i) => Math.sin(i / step) * 0.5)
const encode = async (type, channels, { rate = 48000, bitrate = 256, ...rest } = {}) => encodeLossy(channels, rate, { type, bitrate, module: await module(type), ...rest })

/** The sizes of an MP3's frames, by their own headers. */
function framesOf (bytes) {
  const sizes = []
  for (let at = 0; at < bytes.length; at += sizes.at(-1)) {
    expect([bytes[at], bytes[at + 1]]).toEqual([0xff, 0xfb])
    const [bitrate, rate] = [{ 9: 128, 11: 192, 13: 256, 14: 320 }[bytes[at + 2] >> 4], [44100, 48000][bytes[at + 2] >> 2 & 3]]
    sizes.push(Math.floor(144000 * bitrate / rate) + (bytes[at + 2] >> 1 & 1))
  }
  return sizes
}

describe('an MP3', () => {
  it.each([[48000, 2, 256], [44100, 2, 128], [44100, 1, 192], [48000, 1, 320]])('says at %i Hz in %i channels at %i kbit/s how long the sound is, so that a player gives back that and no more', async (rate, count, bitrate) => {
    for (const frames of [1, 1152, 70000]) {
      const bytes = await encode('mp3', [tone(frames, 20), tone(frames, 33)].slice(0, count), { rate, bitrate })
      const sizes = framesOf(bytes)
      const view = new DataView(bytes.buffer)
      const at = 4 + (count === 1 ? 17 : 32)
      expect(String.fromCharCode(...bytes.subarray(at, at + 4))).toBe('Info')
      expect([view.getUint32(at + 8), view.getUint32(at + 12)]).toEqual([sizes.length - 1, bytes.length])
      const both = view.getUint32(at + 120 + 20) & 0xffffff
      const [delay, padding] = [both >> 12, both & 4095]
      expect(delay).toBe(576)
      expect((sizes.length - 1) * 1152 - delay - padding).toBe(frames)
      // A decoder is 529 samples late, and has them from what follows the sound.
      expect(padding).toBeGreaterThanOrEqual(529)
    }
  })
})

describe('an Ogg Vorbis', () => {
  it.each([[96000, 2], [44100, 1]])('holds at %i Hz in %i channels as many samples as went in', async (rate, count) => {
    const bytes = await encode('ogg', [tone(70000, 20), tone(70000, 33)].slice(0, count), { rate })
    const view = new DataView(bytes.buffer)
    const last = Buffer.from(bytes.buffer).lastIndexOf('OggS')
    expect([bytes[39], view.getUint32(40, true), Number(view.getBigUint64(last + 6, true))]).toEqual([count, rate, 70000])
  })
})

describe.each(['mp3', 'ogg'])('either, %s', type => {
  it('is larger for a higher bitrate, and the same each time', async () => {
    const noise = [1, 2].map(seed => Float32Array.from({ length: 96000 }, () => { seed = seed * 48271 % 2147483647; return seed / 2147483647 - 0.5 }))
    const sizes = []
    for (const bitrate of [128, 192, 256, 320]) sizes.push((await encode(type, noise, { bitrate })).length)
    expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => a - b))
    expect(await encode(type, noise)).toEqual(await encode(type, noise))
  })

  it('stops where it is told to, and refuses channels of two lengths', async () => {
    const controller = new AbortController()
    const working = encode(type, [tone(400000, 20)], { signal: controller.signal })
    controller.abort()
    await expect(working).rejects.toThrow(/abort/i)
    await expect(encode(type, [tone(10, 20), tone(11, 20)])).rejects.toThrow('every channel must be the same length')
  })
})
