// src/model/SongParts.js
//
// The parts a song is made of on the simple page (docs/phone-songs.md): what each has across its grid, the instrument it is played on and the phrase it
// begins with. The notes come from the key of the session, so that any of them sounds well with any other.
import { SCALES, KEY_NAMES } from './Scale.js'
import { stepsOf } from './StepPattern.js'

const DRUMS = Object.freeze([
  // General MIDI's pitches, the first being the one a new note gets.
  { name: 'Kick', pitches: [36, 35] },
  { name: 'Snare', pitches: [40, 38] },
  { name: 'Clap', pitches: [39] },
  { name: 'Hat', pitches: [42] },
  { name: 'Tom', pitches: [45] }
])

const FIVE = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] }
// Three notes each, with the letter's ending: the chords of the key that are plainly major or minor, the lowest first.
const CHORDS = {
  major: [[[0, 4, 7], ''], [[2, 5, 9], 'm'], [[5, 9, 12], ''], [[7, 11, 14], ''], [[9, 12, 16], 'm']],
  minor: [[[0, 3, 7], 'm'], [[3, 7, 10], ''], [[5, 8, 12], 'm'], [[7, 10, 14], 'm'], [[8, 12, 15], '']]
}
// A scale with a minor third and no major one.
export const kindOf = ({ scale }) => (SCALES[scale].includes(3) && !SCALES[scale].includes(4) ? 'minor' : 'major')
const nameOf = (key, degree) => KEY_NAMES[(key.root + degree) % 12]
const five = (octave, key) => FIVE[kindOf(key)].map(degree => ({ name: nameOf(key, degree), pitches: [octave + key.root + degree] }))
const chords = (octave, key) => CHORDS[kindOf(key)].map(([degrees, ending]) => ({ name: nameOf(key, degrees[0]) + ending, pitches: degrees.map(d => octave + key.root + d), together: true }))

/** A column pressed every so many beats from `first`, over two bars of four. */
const every = (beats, first, column) => Array.from({ length: Math.ceil((8 - first) / beats) }, (_, i) => [column, first + i * beats])

/**
 * `layout(key)` is what StepPattern reads and writes a clip by. `phrase` is `[column, beat, beats]` over two bars of four. `others` are more of them, for
 * Surprise me. `sounds` are what Change the sound offers, the first being what a new part has. `words` is what its notes are called.
 */
export const PARTS = Object.freeze([
  {
    name: 'Drums', words: 'beat', plugin: 'drumkit', gain: 0.36,
    sounds: [
      { name: 'Plain', settings: {} },
      { name: 'Boomy', settings: { kick_pitch: 0.15, kick_decay: 0.75, kick_punch: 0.3, snare_tone: 0.3, tom1_pitch: 0.2, tom1_decay: 0.7, master_reverb: 0.35 } },
      { name: 'Tight', settings: { kick_pitch: 0.5, kick_decay: 0.2, snare_tone: 0.7, snare_snap: 0.8, hh_closed_decay: 0.12, tom1_decay: 0.2, master_reverb: 0 } },
      { name: 'Crunchy', settings: { kick_drive: 0.7, bit_crush: 0.55, master_drive: 0.6, master_reverb: 0.05 } },
      { name: 'Metal', settings: { snare_metal: 0.8, clap_metal: 0.7, hh_closed_metal: 0.8, tom1_metal: 0.8 } }
    ],
    layout: () => ({ columns: DRUMS, step: 0.5, longest: 0.25 }),
    phrase: [...Array.from({ length: 16 }, (_, i) => [3, i / 2, 0.25]), ...[0, 2, 4, 6].map(b => [0, b, 0.25]), ...[1, 3, 5, 7].map(b => [1, b, 0.25])],
    others: [
      // Four on the floor, with the hat between.
      [...every(1, 0, 0), ...every(1, 0.5, 3), ...every(2, 1, 2)],
      // Half time.
      [...every(1, 0, 3), [0, 0], [0, 1.5], [0, 4], [0, 5.5], [1, 2], [1, 6], [2, 6]],
      // A gallop on the tom.
      [...every(2, 0, 0), ...every(2, 1, 1), ...every(4, 2.5, 4), ...every(4, 3.5, 4), ...every(1, 0.5, 3)],
      // Off the beat.
      [...every(0.5, 0, 3), [0, 0], [0, 1.5], [0, 3], [0, 4], [0, 5.5], [0, 6.5], [1, 1], [1, 3], [1, 5], [1, 7], [2, 7.5]],
      // Claps in answer.
      [...every(2, 0, 0), [2, 1], [2, 1.5], [2, 3], [2, 5], [2, 5.5], [2, 7], ...every(1, 0.5, 3)]
    ].map(hits => hits.map(([column, at]) => [column, at, 0.25]))
  },
  {
    name: 'Bass', words: 'notes', plugin: 'pulse', gain: 0.4,
    sounds: [
      { name: 'Warm', settings: { waveform: 0, cutoff: 900, attack: 5, release: 120 } },
      { name: 'Buzzy', settings: { waveform: 0, cutoff: 3500, attack: 2, release: 80 } },
      { name: 'Hollow', settings: { waveform: 1, cutoff: 700, attack: 5, release: 120 } },
      { name: 'Round', settings: { waveform: 2, cutoff: 1200, attack: 8, release: 200 } },
      { name: 'Robot', settings: { waveform: 1, cutoff: 5000, attack: 1, release: 30 } }
    ],
    layout: key => ({ columns: five(36, key), step: 0.5, longest: 1, oneAtATime: true }),
    phrase: [[0, 0, 1], [0, 1.5, 0.5], [0, 2, 1], [4, 4, 1], [4, 5.5, 0.5], [3, 6, 1]],
    others: [
      [...every(1, 0, 0), ...every(1, 0.5, 0)].filter(([, at]) => at !== 7.5).map(([c, at]) => [at < 4 ? 0 : 3, at, 0.5]),
      [[0, 0, 1], [2, 1, 1], [3, 2, 1], [2, 3, 1], [0, 4, 1], [2, 5, 1], [4, 6, 1], [3, 7, 1]],
      [[0, 0, 1], [0, 2.5, 0.5], [0, 3, 1], [4, 4, 1], [4, 6.5, 0.5], [3, 7, 1]],
      [[3, 0, 0.5], [3, 0.5, 0.5], [0, 1, 1], [3, 4, 0.5], [3, 4.5, 0.5], [1, 5, 1], [2, 7, 1]]
    ]
  },
  {
    name: 'Chords', words: 'chords', plugin: 'canticle', gain: 0.16,
    sounds: [
      { name: 'Pad', settings: { model: 2 } },
      { name: 'Piano', settings: { model: 0 } },
      { name: 'Organ', settings: { model: 1, sustain: 0.95 } },
      { name: 'Bells', settings: { model: 4, sustain: 0.4, release: 0.6 } },
      { name: 'Choir', settings: { model: 2, attack: 0.3, ensemble: 3, movement: 0.5 } }
    ],
    layout: key => ({ columns: chords(48, key), step: 1, longest: 4, oneAtATime: true }),
    phrase: [[0, 0, 4], [2, 4, 2], [3, 6, 2]],
    others: [
      [[4, 0, 4], [2, 4, 4]],
      [[0, 0, 2], [3, 2, 2], [4, 4, 2], [2, 6, 2]],
      [[2, 0, 4], [0, 4, 4]],
      [[0, 0, 1], [0, 2, 1], [2, 4, 1], [3, 6, 1]],
      [[1, 0, 4], [3, 4, 4]]
    ]
  },
  {
    name: 'Tune', words: 'notes', plugin: 'canticle', gain: 0.44,
    sounds: [
      { name: 'Pluck', settings: { model: 3 } },
      { name: 'Piano', settings: { model: 0 } },
      { name: 'Whistle', settings: { model: 1, tone: 0.3, sustain: 0.95 } },
      { name: 'Bells', settings: { model: 4, sustain: 0.4, release: 0.6 } },
      { name: 'Music box', settings: { model: 3, range: 2, decay: 0.2, metal: 0.5 } }
    ],
    layout: key => ({ columns: five(72, key), step: 0.5, longest: 0.5 }),
    phrase: [[2, 0, 0.5], [3, 1, 0.5], [4, 2, 0.5], [3, 3, 0.5], [2, 4, 0.5], [1, 5, 0.5], [0, 6, 0.5]],
    others: [
      [[0, 0], [1, 0.5], [2, 1], [3, 2], [2, 3], [0, 4], [1, 4.5], [2, 5], [0, 6]],
      [[4, 0], [3, 0.5], [2, 1.5], [4, 2], [3, 2.5], [2, 3.5], [1, 4], [2, 5], [0, 6]],
      [[2, 0], [2, 0.5], [2, 1.5], [3, 2], [2, 3], [1, 4], [1, 4.5], [1, 5.5], [2, 6], [0, 7]],
      [[0, 0], [2, 1], [4, 2], [4, 3.5], [3, 4], [2, 5], [1, 6]],
      [[3, 0.5], [3, 1], [4, 1.5], [2, 2.5], [3, 4.5], [3, 5], [1, 5.5], [0, 6.5]]
    ].map(notes => notes.map(([column, at]) => [column, at, 0.5]))
  }
])

/**
 * What a sound sets: every setting that any sound of the part has, so that going from one to another leaves nothing behind. `usual(symbol)` is the plugin's own
 * value for one that this sound does not state.
 */
export function soundSettings (part, sound, usual) {
  const symbols = [...new Set(part.sounds.flatMap(s => Object.keys(s.settings)))]
  return Object.fromEntries(symbols.map(symbol => [symbol, sound.settings[symbol] ?? usual(symbol)]))
}

/** The notes a part begins with, as many as there is room for in `beats`. */
export function phraseOf (part, key, beats, phrase = part.phrase) {
  const { columns } = part.layout(key)
  return phrase.filter(([, at]) => at < beats)
    .flatMap(([column, at, long]) => {
      const { pitches, together } = columns[column]
      return (together ? pitches : pitches.slice(0, 1)).map(pitch => ({ startBeat: at, lengthBeats: Math.min(long, beats - at), pitch, velocity: 90 }))
    })
}

/** The notes of another of the part's phrases than those it has now. `random` gives a number from 0 up to 1. */
export function surprise (part, key, beats, now, random) {
  const said = notes => JSON.stringify(notes.map(n => [n.startBeat, n.pitch]).sort((a, b) => a[0] - b[0] || a[1] - b[1]))
  const choices = [part.phrase, ...part.others].map(phrase => phraseOf(part, key, beats, phrase)).filter(notes => said(notes) !== said(now))
  return choices[Math.floor(random() * choices.length)]
}

/**
 * Which part a clip is, or null where no grid can draw it. `drums` is whether a drum kit plays it, `label` what its track is called, and `key` the key of the
 * session or null. It is the part whose grid leaves the fewest notes out, and between equals the one the track is named for.
 */
export function partOf (clip, { drums, label, key, beatsPerBar }) {
  if (!drums && key === null) return null
  const fits = PARTS.filter(part => (part.name === 'Drums') === drums)
    .map(part => ({ part, steps: stepsOf(clip, { beatsPerBar, layout: part.layout(key) }) }))
    .filter(({ steps }) => steps && (steps.on.size > 0 || steps.others === 0))
    .sort((a, b) => a.steps.others - b.steps.others || (b.part.name === label) - (a.part.name === label))
  return fits[0]?.part ?? null
}
