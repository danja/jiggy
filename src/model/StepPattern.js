// src/model/StepPattern.js
//
// A clip as steps: which sound is on which step, for the grids on the simple page (docs/phone-songs.md). Worked out from the clip's notes each time and
// kept nowhere, so what was made or changed in the studio is read the same way. What does not fall on a step, or is a sound the grid has no column for, is
// counted and left alone.
//
// A layout (src/model/SongParts.js) is `{ columns, step, longest, oneAtATime }`. A column is `{ name, pitches, together }`: any one of the pitches, or with `together`
// all of them, which is a chord. `step` is the coarsest step and `longest` the most a new note lasts, in beats. With `oneAtATime` a new note takes the
// place of any other on its step, and lasts until the next.

// As many bars as there is room to choose between on a phone.
export const MOST_BARS = 4
const NEAR = 1e-6
const STEPS = [1, 0.5, 0.25]
const FINEST = STEPS.at(-1)

/** What repeats: the loop of a clip that has one shorter than itself, and otherwise all of it. */
export const patternBeats = clip => (clip.loopBeats && clip.loopBeats < clip.lengthBeats ? clip.loopBeats : clip.lengthBeats)
const isOn = (beat, step) => Math.abs(beat / step - Math.round(beat / step)) < NEAR
const isAt = (note, beat) => Math.abs(note.startBeat - beat) < NEAR

/** The notes on one beat that make a column sound, or none where it does not. */
function sounding (notes, { pitches, together }, beat) {
  const here = notes.filter(n => isAt(n, beat) && pitches.includes(n.pitch))
  return together && !pitches.every(p => here.some(n => n.pitch === p)) ? [] : here
}

/** Which column a note is part of, or -1 where the grid has none for it. */
export const columnOf = (notes, columns, note) => columns.findIndex(c => sounding(notes, c, note.startBeat).includes(note))

/**
 * The clip as steps, `{ bars, stepsPerBar, step, on, others }`: `step` in beats, `on` a set of `cellKey(column, step)`, and `others` how many notes in the
 * pattern are not in it. Null when it is no whole number of bars up to four, or cannot be edited.
 */
export function stepsOf (clip, { beatsPerBar, layout }) {
  if (clip.kind !== 'midi' || clip.locked) return null
  const beats = patternBeats(clip)
  const bars = beats / beatsPerBar
  if (!(Number.isInteger(bars) && bars >= 1 && bars <= MOST_BARS)) return null
  const notes = clip.notes.filter(n => n.startBeat < beats)
  const { columns } = layout
  const known = notes.filter(n => isOn(n.startBeat, FINEST) && columnOf(notes, columns, n) >= 0)
  // The coarsest that has them all.
  const step = STEPS.filter(s => s <= layout.step).find(s => known.every(n => isOn(n.startBeat, s)))
  const on = new Set(known.flatMap(n => columns.flatMap((c, i) => (sounding(notes, c, n.startBeat).includes(n) ? [cellKey(i, Math.round(n.startBeat / step))] : []))))
  return { bars, stepsPerBar: beatsPerBar / step, step, on, others: notes.length - known.length }
}

export const cellKey = (column, step) => `${column}:${step}`

/** The clip's notes with one cell put in or taken out. Every note the grid does not draw stays as it was. */
export function toggleStep (clip, { column, step, beats, layout }) {
  const { columns, longest, oneAtATime } = layout
  const at = step * beats
  const wanted = columns[column]
  const here = sounding(clip.notes, wanted, at)
  if (here.length > 0) return clip.notes.filter(note => !here.includes(note))
  const drawn = note => columns.some(c => c.pitches.includes(note.pitch))
  const later = clip.notes.filter(n => drawn(n) && n.startBeat > at + NEAR).map(n => n.startBeat)
  const room = Math.min(patternBeats(clip), ...(oneAtATime ? later : [])) - at
  const kept = !oneAtATime
    ? clip.notes
    : clip.notes.filter(n => !(drawn(n) && isAt(n, at))).map(n => (drawn(n) && n.startBeat < at && n.startBeat + n.lengthBeats > at ? { ...n, lengthBeats: at - n.startBeat } : n))
  const pitches = wanted.together ? wanted.pitches : wanted.pitches.slice(0, 1)
  return [...kept, ...pitches.map(pitch => ({ startBeat: at, lengthBeats: Math.min(longest, room), pitch, velocity: 100 }))]
}

/** Which step of the pattern sounds at a beat of the piece, or null outside the clip. */
export function stepAt (clip, beat, stepBeats) {
  const inside = beat - clip.startBeat
  if (inside < 0 || inside >= clip.lengthBeats) return null
  return Math.floor((inside % patternBeats(clip)) / stepBeats + NEAR)
}
