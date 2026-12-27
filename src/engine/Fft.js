// src/engine/Fft.js

/** The turns of a transform of each length, kept: working them out took longer than the transform. */
const turns = new Map()
function turnsOf (n) {
  if (!turns.has(n)) {
    turns.set(n, {
      cos: Float64Array.from({ length: n / 2 }, (_, k) => Math.cos(-2 * Math.PI * k / n)),
      sin: Float64Array.from({ length: n / 2 }, (_, k) => Math.sin(-2 * Math.PI * k / n))
    })
  }
  return turns.get(n)
}

/** An in-place FFT of `re` and `im`, whose length is a power of two. */
export function fft (re, im) {
  const n = re.length
  const { cos, sin } = turnsOf(n)
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const every = n / size
    for (let k = 0; k < size / 2; k++) {
      const c = cos[k * every]; const s = sin[k * every]
      for (let i = k; i < n; i += size) {
        const j = i + size / 2
        const x = re[j] * c - im[j] * s; const y = re[j] * s + im[j] * c
        re[j] = re[i] - x; im[j] = im[i] - y
        re[i] += x; im[i] += y
      }
    }
  }
}
