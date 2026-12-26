// src/host/Mp3Info.js
//
// The frame of silence at the front of an MP3 that says what is in the rest: how many frames, how long, and how many samples at each end are the
// encoder's and not the sound's. An MP3 is whole frames of 1152 samples and an encoder begins late, so without it a player starts the sound some
// 23 ms late and ends it in silence. The layout is Xing's, with LAME's addition.

const FRAME_SAMPLES = 1152
/** The samples LAME puts before the sound. What a decoder adds of its own it knows of itself. */
const ENCODER_DELAY = 576
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const RATES = [44100, 48000, 32000]

const CRC = Uint16Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? n >> 1 ^ 0xa001 : n >> 1
  return n
})
const crcOf = bytes => bytes.reduce((crc, byte) => crc >> 8 ^ CRC[(crc ^ byte) & 0xff], 0)

/** What the four bytes at the front of an MPEG 1 layer 3 frame say. */
function headerAt (bytes, at) {
  const bitrate = BITRATES[bytes[at + 2] >> 4]
  const rate = RATES[bytes[at + 2] >> 2 & 3]
  if (bytes[at] !== 0xff || bytes[at + 1] !== 0xfb || !bitrate || !rate) throw new Error(`there is no MP3 frame at byte ${at}`)
  const size = Math.floor(144000 * bitrate / rate)
  return { bitrate, mono: bytes[at + 3] >> 6 === 3, size, whole: size + (bytes[at + 2] >> 1 & 1) }
}

/** The info frame for `music`, the constant bitrate frames LAME made of a sound of `length` samples. */
export function infoFrame (music, length) {
  let frames = 0
  for (let at = 0; at < music.length; at += headerAt(music, at).whole) frames++
  const { bitrate, mono, size } = headerAt(music, 0)
  const padding = frames * FRAME_SAMPLES - ENCODER_DELAY - length
  if (padding < 0 || padding > 4095) throw new Error(`${frames} MP3 frames do not hold ${length} samples`)

  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  const ascii = (at, text) => { for (let i = 0; i < text.length; i++) bytes[at + i] = text.charCodeAt(i) }
  bytes.set(music.subarray(0, 4))
  bytes[2] &= ~2 // Not a frame with a byte more.
  const xing = 4 + (mono ? 17 : 32)
  ascii(xing, 'Info')
  view.setUint32(xing + 4, 0b1111) // All four of the fields that follow.
  view.setUint32(xing + 8, frames)
  view.setUint32(xing + 12, size + music.length)
  // Where each hundredth of the time is, in 256ths of the file.
  for (let i = 0; i < 100; i++) bytes[xing + 16 + i] = Math.floor(i * 256 / 100)

  const lame = xing + 120
  ascii(lame, 'LAME3.100')
  bytes[lame + 9] = 1 // A constant bitrate.
  bytes[lame + 20] = Math.min(bitrate, 255)
  bytes[lame + 21] = ENCODER_DELAY >> 4
  bytes[lame + 22] = (ENCODER_DELAY & 15) << 4 | padding >> 8
  bytes[lame + 23] = padding & 0xff
  view.setUint32(lame + 28, size + music.length)
  view.setUint16(lame + 32, crcOf(music))
  view.setUint16(lame + 34, crcOf(bytes.subarray(0, lame + 34)))
  return bytes
}
