// src/quality/Layout.js
//
// When each bar of a song is, so that seconds of sound and beats of notes can be put in the same bar at any tempo and in any time signature.

/** Slots in a beat: a twelfth takes sixteenths and triplets both, and notes moved a little to sound played stay in theirs. */
export const SLOTS_PER_BEAT = 12

/** `bars` is `[{ seconds, beats }]`, where each starts and how many beats it has, and `endSeconds` where the last one ends. */
export function createLayout ({ bars, endSeconds }) {
  if (!Array.isArray(bars) || bars.length === 0) throw new Error('a song has at least one bar')
  const starts = [...bars.map(b => b.seconds), endSeconds]
  if (starts.some((s, i) => !Number.isFinite(s) || (i > 0 && s <= starts[i - 1]))) throw new Error('each bar starts after the one before it, in seconds, and the song ends after the last')
  const beats = []
  let beat = 0
  for (const { beats: length } of bars) {
    if (!(length > 0)) throw new Error(`a bar has beats: ${length}`)
    beats.push(beat)
    beat += length
  }
  beats.push(beat)
  // The last start at or before, or -1 before the first and past the end.
  const last = (list, value) => {
    if (value < list[0] || value >= list[list.length - 1]) return -1
    let low = 0
    let high = list.length - 1
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (list[middle] <= value) low = middle
      else high = middle
    }
    return low
  }
  return Object.freeze({
    count: bars.length,
    beatsIn: bar => bars[bar].beats,
    startOf: bar => starts[bar],
    barAtSeconds: seconds => last(starts, seconds),
    /** `{ bar, slot }` for a beat, or null outside the song. A note a little ahead of a bar line belongs to the bar it leads into. */
    placeOfBeat (value) {
      const at = Math.round(value * SLOTS_PER_BEAT) / SLOTS_PER_BEAT
      const bar = last(beats, at + 1e-9)
      return bar < 0 ? null : { bar, slot: Math.round((at - beats[bar]) * SLOTS_PER_BEAT) }
    },
    beatAtSeconds (seconds) {
      const bar = last(starts, seconds)
      return bar < 0 ? null : beats[bar] + (seconds - starts[bar]) / (starts[bar + 1] - starts[bar]) * bars[bar].beats
    }
  })
}

/** Sections as `[{ name, from, to }]` in bars counted from 0, `to` not included, from `[{ name, fromBar, bars }]` where bars are counted from 1. */
export function checkSections (sections, layout) {
  return sections.map(({ name, fromBar, bars }) => {
    if (typeof name !== 'string' || name === '') throw new Error('a section has a name')
    const from = fromBar - 1
    if (!Number.isInteger(from) || !Number.isInteger(bars) || from < 0 || bars < 1 || from + bars > layout.count) {
      throw new Error(`section ${name} is outside the song: ${bars} bars from bar ${fromBar} of ${layout.count}`)
    }
    return { name, from, to: from + bars }
  })
}
