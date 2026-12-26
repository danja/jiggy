// web/app/Blocks.js
//
// The blocks of the song on the simple page: which one is chosen, what is done with it, and which part of the song comes round. The blocks are read from the
// session (src/model/SongBlocks.js), and a song without them, as most made in the studio, has no row.
import { readBlocks } from '../../src/model/SongBlocks.js'
import { copyBlock, moveBlock, removeBlock } from '../../src/ops/BlockEdits.js'
import { createBlockRow } from '../../src/ui/BlockRow.js'

const WORK = {
  again: ['Same again', (d, id) => copyBlock(d, id)],
  copy: ['Copy a block', (d, id) => copyBlock(d, id, { fresh: true })],
  left: ['Move a block', (d, id) => moveBlock(d, id, -1)],
  right: ['Move a block', (d, id) => moveBlock(d, id, 1)],
  remove: ['Take out a block', (d, id) => removeBlock(d, id)]
}

const sameLoop = (a, b) => a !== null && b !== null && a.enabled === b.enabled && a.start === b.start && a.end === b.end

/** `onChoose()` is to draw the page again, `draw` here with it. `busy()` gives why the song must stay as it is for now, or null. */
export function createBlocks (ctx, { onChoose, busy }) {
  const { document, $, log } = ctx
  let chosen = null
  // Where the chosen one is, so that when it goes the one in its place is chosen.
  let place = 0
  let working = false
  // 'song', 'chosen' or 'once', the loop that comes to, and the last place played under it.
  let heard = 'song'
  let round = null
  let beatNow = null

  const row = createBlockRow(document, { onChoose: choose, onDo: (what, id) => act(what, id).catch(error => log(error.message, 'error')) })
  $('blocks-mount').append(row.element)

  // Asked at every frame while it plays, and every note is looked at to answer.
  let last = { project: null, revision: null, blocks: null }
  function read () {
    const { project } = ctx.dispatcher
    if (last.project !== project || last.revision !== project.revision) last = { project, revision: project.revision, blocks: readBlocks(project) }
    return last.blocks
  }
  const current = () => read()?.find(b => b.id === chosen) ?? null

  function draw () {
    // Half way through a move they are not a row.
    if (working) return
    const blocks = read()
    $('blocks').hidden = blocks === null
    if (blocks === null) { follow(); return }
    if (!blocks.some(b => b.id === chosen)) chosen = blocks[Math.min(place, blocks.length - 1)].id
    place = blocks.findIndex(b => b.id === chosen)
    row.draw(blocks, chosen)
    follow()
  }

  function choose (id) {
    chosen = id
    onChoose()
    // To hear what was chosen. Stopped, Play then begins there.
    if (busy() === null) ctx.transport.seek(current().startBeat)
  }

  async function act (what, id) {
    const reason = busy()
    if (reason) throw new Error(reason)
    if (working) return
    working = true
    try {
      await ctx.history.finish()
      const [label, work] = WORK[what]
      chosen = await ctx.dispatcher.grouped(async d => work(d, id), { label }) ?? id
    } finally { working = false }
    onChoose()
  }

  /** What should come round: the chosen block, nothing, or what the session says, which is null. */
  function wanted () {
    const block = heard === 'song' ? null : current()
    if (!block) return null
    return { start: block.startBeat, end: block.startBeat + block.lengthBeats, enabled: heard === 'chosen' }
  }

  /**
   * Go on from the same place in the song when what comes round has changed, by an edit, an undo or a visit to a grid. The place is counted from when
   * Play was pressed and the length that comes round, so without this it would jump.
   */
  function follow () {
    ctx.dispatcher.setLoopNow(wanted())
    const { loop } = ctx.dispatcher.transport()
    if (sameLoop(loop, round)) return
    const known = round !== null
    round = loop
    if (!known || beatNow === null || !ctx.transport.playing()) return
    const inside = !loop.enabled || (beatNow >= loop.start && beatNow < loop.end)
    ctx.transport.seek(inside ? beatNow : loop.start)
  }

  function hear (what) {
    heard = what
    follow()
  }

  return {
    draw,
    read,
    current,
    /** Only the chosen block comes round, while its notes are being written. */
    hearChosen: () => hear('chosen'),
    /** Nothing comes round, for a recording: sung over the end, it would be laid over the beginning. Stopped, it begins at the chosen block. */
    hearOnce () {
      hear('once')
      const block = current()
      if (block && !ctx.transport.playing()) ctx.transport.seek(block.startBeat)
    },
    hearSong: () => hear('song'),
    /** A different song: begin at its first block, with nothing left of what was heard of the last. */
    reset () {
      chosen = null
      place = 0
      heard = 'song'
      round = null
    },
    playhead (beat) {
      // Counted against a loop that has just changed it is not where the music is; `follow` has yet to see to that.
      if (beat === null) beatNow = null
      else if (sameLoop(ctx.dispatcher.transport().loop, round)) beatNow = beat
      const blocks = beat === null || !ctx.dispatcher ? null : read()
      const at = blocks?.findIndex(b => beat >= b.startBeat && beat < b.startBeat + b.lengthBeats) ?? -1
      row.now(at < 0 ? null : at)
    }
  }
}
