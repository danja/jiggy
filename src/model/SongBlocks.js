// src/model/SongBlocks.js
//
// A song as a row of blocks, such as A A B A, for the simple page (docs/phone-songs.md). A block is a region, and what is in it is whatever clips are there. Read from
// the project each time and kept nowhere, so an arrangement made or changed in the studio is read the same way.
import { MOST_BARS } from './StepPattern.js'

const NEAR = 1e-6
export const near = (a, b) => Math.abs(a - b) < NEAR

const letters = function * () {
  for (let n = 0; ; n++) yield (n >= 26 ? String.fromCharCode(64 + Math.floor(n / 26)) : '') + String.fromCharCode(65 + n % 26)
}
/** The first letter that is not taken: A to Z, then AA. */
export function nextLetter (taken) {
  for (const letter of letters()) if (!taken.has(letter)) return letter
}

/** The clips that are all inside a block. */
export const clipsInside = (project, { startBeat, lengthBeats }) =>
  project.arrangementClips.filter(c => c.startBeat > startBeat - NEAR && c.startBeat + c.lengthBeats < startBeat + lengthBeats + NEAR)

/** What is played in a block, but for recordings: two verses with their own words are still one block. */
function played (project, block) {
  const rounded = n => Math.round(n / NEAR)
  return JSON.stringify(clipsInside(project, block).filter(c => c.kind === 'midi').map(c => [
    c.track, rounded(c.startBeat - block.startBeat), rounded(c.lengthBeats), c.loopBeats ?? null, c.muted,
    c.notes.map(n => [rounded(n.startBeat), rounded(n.lengthBeats), n.pitch, n.velocity, n.chance ?? 1]), (c.controllers ?? []).map(e => [rounded(e.atBeat), e.controller, e.value])
  ]).sort())
}

/**
 * The blocks in order, `{ id, startBeat, lengthBeats, letter, same }`, or null where the regions are not one after another from the start, each one to four whole bars.
 * `same` is the ids of the blocks that are this one again: those with its name and its notes. One of a name whose notes are not those of the first has a
 * letter of its own.
 */
export function readBlocks (project) {
  const { beatsPerBar, signaturePoints } = project.transport
  const regions = [...project.regions].sort((a, b) => a.startBeat - b.startBeat)
  let end = 0
  for (const { startBeat, lengthBeats } of regions) {
    const bars = lengthBeats / beatsPerBar
    if (!near(startBeat, end) || !near(bars, Math.round(bars)) || Math.round(bars) < 1 || Math.round(bars) > MOST_BARS) return null
    end = startBeat + lengthBeats
  }
  if (regions.length === 0 || (signaturePoints ?? []).length > 0) return null

  const groups = new Map()
  for (const region of regions) {
    const key = JSON.stringify([region.label, played(project, region)])
    groups.set(key, [...(groups.get(key) ?? []), region])
  }
  const taken = new Set(regions.map(r => r.label).filter(Boolean))
  const named = new Set()
  const found = new Map()
  for (const same of groups.values()) {
    const { label } = same[0]
    const letter = label && !named.has(label) ? label : nextLetter(taken)
    named.add(letter)
    taken.add(letter)
    for (const { id, startBeat, lengthBeats } of same) found.set(id, { id, startBeat, lengthBeats, letter, same: same.map(r => r.id) })
  }
  return regions.map(r => found.get(r.id))
}

/** Where the song ends, which is past the last block when the studio put more after it. */
export const endOf = (project, blocks) =>
  Math.max(...blocks.map(b => b.startBeat + b.lengthBeats), ...project.arrangementClips.filter(c => c.kind === 'midi').map(c => c.startBeat + c.lengthBeats))
