// src/ops/BlockEdits.js
//
// Copying, moving and removing the blocks of a song (src/model/SongBlocks.js). A block takes along all that sounds in it: a clip that runs over its edge, as a recording
// may, is cut there. What comes after closes up or makes room, markers too. The automation and the tempo stay where they are, as they do under a razor edit.
//
// Each is several edits through `d`, which is the dispatcher of a group (OpDispatcher.grouped), so it is one step to undo.
import { splitClip, pasteClips } from '../model/ClipEdit.js'
import { copyArea, closeArea } from '../model/RazorEdit.js'
import { readBlocks, endOf, near, nextLetter } from '../model/SongBlocks.js'

function apply (d, changes) {
  if (changes.length === 0) return
  const result = d.apply(changes)
  if (!result.ok) throw new Error(result.message)
}

/** The block and the rest, with each block's own letter written down first, so that what was read from the notes outlasts the edit. */
function begin (d, id) {
  if (d.project.clips.some(c => c.locked)) throw new Error('something in this song is locked in the studio, so its blocks stay as they are')
  const blocks = readBlocks(d.project)
  const index = blocks?.findIndex(b => b.id === id) ?? -1
  if (index < 0) throw new Error('that block is no longer there')
  const names = new Map(d.project.regions.map(r => [r.id, r.label]))
  apply(d, blocks.filter(b => names.get(b.id) !== b.letter).map(b => ({ op: 'setRegion', id: b.id, label: b.letter })))
  return { blocks, index, block: blocks[index], end: blocks[index].startBeat + blocks[index].lengthBeats }
}

function cutAt (d, beat) {
  const across = d.project.arrangementClips.filter(c => c.startBeat < beat && !near(c.startBeat, beat) && c.startBeat + c.lengthBeats > beat && !near(c.startBeat + c.lengthBeats, beat))
  for (const { id } of across) apply(d, splitClip(d.project, id, beat, { transport: d.transport() }))
}

/** Move what begins from one beat up to another: clips, blocks and markers. */
function shift (d, from, to, by) {
  const inside = beat => (beat > from || near(beat, from)) && beat < to && !near(beat, to)
  const { arrangementClips, regions, markers } = d.project
  return [
    ...arrangementClips.filter(c => inside(c.startBeat)).map(c => ({ op: 'setClip', id: c.id, startBeat: c.startBeat + by })),
    ...regions.filter(r => inside(r.startBeat)).map(r => ({ op: 'setRegion', id: r.id, startBeat: r.startBeat + by })),
    ...markers.filter(m => inside(m.atBeat)).map(m => ({ op: 'setMarker', id: m.id, atBeat: m.atBeat + by }))
  ]
}

/** The song comes round at its new end. */
function finish (d) {
  if (d.project.transport.loopEnabled) apply(d, [{ op: 'setTransport', loopStart: 0, loopEnd: endOf(d.project, readBlocks(d.project)) }])
}

/** Put the block in again after itself: the same block, or with `fresh` one with a letter of its own, to be changed. Gives the id of the new one. */
export function copyBlock (d, id, { fresh = false } = {}) {
  const { blocks, block, end } = begin(d, id)
  const trackIds = d.project.tracks.map(t => t.id)
  const area = { fromBeat: block.startBeat, toBeat: end, trackIds }
  const holds = d.project.arrangementClips.some(c => c.startBeat < end && !near(c.startBeat, end) && c.startBeat + c.lengthBeats > block.startBeat && !near(c.startBeat + c.lengthBeats, block.startBeat))
  const copied = holds ? copyArea(d.project, area, { transport: d.transport() }) : []
  cutAt(d, end)
  apply(d, shift(d, end, Infinity, block.lengthBeats))
  const made = d.project.nextId('region')
  const letter = fresh ? nextLetter(new Set(blocks.map(b => b.letter))) : block.letter
  apply(d, [
    ...(copied.length ? pasteClips(d.project, copied, { startBeat: end }) : []),
    { op: 'addRegion', id: made, startBeat: end, lengthBeats: block.lengthBeats, label: letter }
  ])
  finish(d)
  return made
}

/** Take a block out and close up. The last one stays: a song without a block has nowhere to put anything. */
export function removeBlock (d, id) {
  const { blocks, block, end } = begin(d, id)
  if (blocks.length === 1) throw new Error('a song has at least one block')
  const { project } = d
  const trackIds = project.tracks.map(t => t.id)
  const clips = project.arrangementClips.some(c => c.startBeat + c.lengthBeats > block.startBeat && !near(c.startBeat + c.lengthBeats, block.startBeat))
  if (clips) apply(d, closeArea(project, { fromBeat: block.startBeat, toBeat: end, trackIds }, { transport: d.transport() }))
  apply(d, [
    { op: 'removeRegion', id },
    ...shift(d, end, Infinity, -block.lengthBeats).filter(change => change.op !== 'setClip' && change.id !== id)
  ])
  finish(d)
}

/** Change places with the next block, or with the one before for `by` -1. */
export function moveBlock (d, id, by) {
  const { blocks, index } = begin(d, id)
  const [first, second] = by > 0 ? [blocks[index], blocks[index + 1]] : [blocks[index - 1], blocks[index]]
  if (!first || !second) throw new Error('there is no block on that side')
  const end = second.startBeat + second.lengthBeats
  for (const beat of [first.startBeat, second.startBeat, end]) cutAt(d, beat)
  apply(d, [...shift(d, first.startBeat, second.startBeat, second.lengthBeats), ...shift(d, second.startBeat, end, -first.lengthBeats)])
}
