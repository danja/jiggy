// tests/web/Blocks.test.js
//
// The blocks of the simple page over a real dispatcher and a stand-in transport: which is chosen, what comes round, and where the music goes on from.
import { describe, it, expect } from 'vitest'
import { parseHTML } from 'linkedom'
import { Project } from '../../src/model/Project.js'
import { OpDispatcher } from '../../src/ops/OpDispatcher.js'
import { createBlocks } from '../../web/app/Blocks.js'

const settle = () => new Promise(resolve => setTimeout(resolve, 5))
function setup (row = 'ABA') {
  const { document, Event } = parseHTML('<div id="blocks" hidden><div id="blocks-mount"></div></div>')
  const project = new Project()
  project.apply([{ op: 'addTrack', id: 't' }, ...[...row].flatMap((label, i) => [
    { op: 'addRegion', id: `r${i}`, startBeat: i * 8, lengthBeats: 8, label },
    { op: 'addClip', track: 't', kind: 'midi', startBeat: i * 8, lengthBeats: 8, notes: [{ startBeat: 0, lengthBeats: 1, pitch: label.charCodeAt(0), velocity: 90 }] }
  ]), { op: 'setTransport', loopStart: 0, loopEnd: row.length * 8, loopEnabled: true }])
  const d = new OpDispatcher({ project, engine: null })
  const seeks = []
  const logs = []
  const flags = { playing: true, busy: null }
  const ctx = { document, $: id => document.getElementById(id), log: m => logs.push(m), dispatcher: d, history: { finish: async () => {} }, transport: { playing: () => flags.playing, seek: beat => seeks.push(beat) } }
  const blocks = createBlocks(ctx, { onChoose: () => blocks.draw(), busy: () => flags.busy })
  // As the page is drawn again after every change, part way through a step too.
  const gone = []
  d.subscribe(() => { blocks.draw(); if (document.getElementById('blocks').hidden) gone.push(d.revision) })
  blocks.draw()
  const press = async id => { document.getElementById(id).dispatchEvent(new Event('click')); await settle() }
  const shown = () => [...document.querySelectorAll('li button')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('')
  return { d, blocks, seeks, logs, flags, press, shown, document, gone }
}

describe('the blocks of the simple page', () => {
  it('keep the block that was worked on chosen, wherever it goes', async () => {
    const { press, shown, d, gone } = setup()
    expect(shown()).toBe('A*BA')
    await press('block-right')
    expect(shown()).toBe('BA*A')
    await press('block-copy')
    expect(shown()).toBe('BAC*A')
    await press('block-remove')
    expect(shown()).toBe('BAA*')
    await d.undo()
    expect(shown()).toBe('BACA*')
    expect(gone, 'hidden for a moment, the row would lose the focus').toEqual([])
  })

  it('go on from the same place when the song gets another length, and from the start when that place is gone', async () => {
    const { press, blocks, seeks, d } = setup()
    blocks.playhead(5)
    await press('block-again')
    expect(seeks).toEqual([5])
    blocks.playhead(30)
    await d.undo()
    expect(seeks).toEqual([5, 0])
  })

  it('have only the chosen one come round while its notes are written, and nothing of that is in the session', async () => {
    const { blocks, press, seeks, d } = setup()
    const { revision } = d
    blocks.playhead(3)
    await press('block-at-2')
    expect(seeks.splice(0)).toEqual([8])
    blocks.hearChosen()
    expect(d.transport().loop).toEqual({ start: 8, end: 16, enabled: true })
    expect(seeks.splice(0), 'from elsewhere, to its start').toEqual([8])
    blocks.playhead(12)
    blocks.hearSong()
    expect(d.transport().loop).toEqual({ start: 0, end: 24, enabled: true })
    expect([seeks, d.revision, d.nextUndo?.() ?? null]).toEqual([[12], revision, null])
  })

  it('have nothing come round for a recording, begin it at the chosen block, and wait until it ends', async () => {
    const { blocks, press, seeks, flags, d, logs, shown } = setup()
    flags.playing = false
    await press('block-at-2')
    seeks.splice(0)
    blocks.hearOnce()
    expect([d.transport().loop.enabled, seeks.splice(0)]).toEqual([false, [8]])
    flags.busy = 'you are recording'
    await press('block-remove')
    expect([logs, shown()]).toEqual([['you are recording'], 'AB*A'])
    await press('block-at-1')
    expect(seeks, 'the music is not moved under a take').toEqual([])
  })

  it('are not shown for a song without them, whose own loop stays', () => {
    const { d, blocks, document } = setup()
    d.apply([{ op: 'removeRegion', id: 'r0' }])
    blocks.hearChosen()
    expect([document.getElementById('blocks').hidden, blocks.current(), d.transport().loop.end]).toEqual([true, null, 24])
  })

  it('leave nothing of one song in the next', () => {
    const { blocks, seeks, d } = setup()
    blocks.playhead(20)
    blocks.hearChosen()
    seeks.splice(0)
    blocks.reset()
    blocks.draw()
    expect([d.transport().loop.end, seeks]).toEqual([24, []])
  })
})
