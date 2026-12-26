// src/host/LossyEncoder.js
//
// Encode rendered audio as an MP3 or as Ogg Vorbis, which leave out what is hardest to hear. The work is LAME's and libvorbis's, built as
// WebAssembly by the package wasm-media-encoders; a page loads the module of the one it wants (web/app/Encoders.js).
import { createEncoder } from 'wasm-media-encoders/esnext'
import { infoFrame } from './Mp3Info.js'
import { pause } from './Pause.js'

/** The quality at which libvorbis writes about so many kbit/s of stereo. It holds the quality, and the bitrate moves. */
const VORBIS_QUALITY = Object.freeze({ 128: 4, 192: 6, 256: 8, 320: 9 })
const SETTINGS = {
  mp3: { mimeType: 'audio/mpeg', settings: bitrate => ({ bitrate }) },
  // The number tells streams in one file apart, and there is one. Left out it is random, and no two exports would be alike.
  ogg: { mimeType: 'audio/ogg', settings: bitrate => ({ vbrQuality: VORBIS_QUALITY[bitrate], oggSerialNo: 1 }) }
}
// Samples between two pauses: some hundredths of a second of work.
const STRETCH = 65536

/**
 * Encode one or two channels of the same length (Float32Array). `type` is 'mp3' or 'ogg', `bitrate` one of BITRATES (src/model/ExportOptions.js)
 * and `module` the encoder of that type, compiled. A player gives back as many samples as went in, each where it was. Returns a Uint8Array.
 */
export async function encodeLossy (channels, sampleRate, { type, bitrate, module, signal }) {
  const { mimeType, settings } = SETTINGS[type]
  const frames = channels[0].length
  if (channels.some(channel => channel.length !== frames)) throw new Error('every channel must be the same length')
  const encoder = await createEncoder(mimeType, module)
  encoder.configure({ sampleRate, channels: channels.length, ...settings(bitrate) })
  const pieces = []
  for (let start = 0; start < frames; start += STRETCH) {
    if (start > 0) await pause()
    signal?.throwIfAborted()
    // What it gives back is its own memory, used again for the next.
    pieces.push(encoder.encode(channels.map(channel => channel.subarray(start, start + STRETCH))).slice())
  }
  pieces.push(encoder.finalize().slice())
  const music = new Uint8Array(await new Blob(pieces).arrayBuffer())
  if (type !== 'mp3') return music
  const info = infoFrame(music, frames)
  const file = new Uint8Array(info.length + music.length)
  file.set(info)
  file.set(music, info.length)
  return file
}
