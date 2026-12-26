// tests/web/Strokes.test.js
import { describe, it, expect } from 'vitest'
import { parseHTML } from 'linkedom'
import { createStrokes } from '../../web/app/Strokes.js'
import { OpDispatcher } from '../../src/ops/OpDispatcher.js'

const REST = 30
function setup () {
  const { document } = parseHTML('<button id="undo"></button><button id="redo"></button>')
  const dispatcher = new OpDispatcher()
  dispatcher.apply([{ op: 'addTrack', id: 'a' }, { op: 'addTrack', id: 'b' }])
  dispatcher.clearHistory()
  const said = []
  const $ = id => document.getElementById(id)
  const strokes = createStrokes({ $, dispatcher, log: m => said.push(m) }, { restMs: REST })
  strokes.mount()
  const level = (id, gain) => strokes.edit(`level ${id}`, 'Change the loudness', d => d.setTrackChannel(id, { gain }))
  const levels = () => dispatcher.project.tracks.map(t => t.channel.gain)
  const press = async id => { $(id).dispatchEvent(new (parseHTML('').Event)('click')); await new Promise(resolve => setTimeout(resolve, 5)) }
  const off = () => ['undo', 'redo'].map(id => $(id).disabled)
  return { strokes, dispatcher, level, levels, press, off, said }
}

describe('undo on the simple page', () => {
  it('takes back a whole drag at once, while it is still going too, and puts it back', async () => {
    const { level, levels, press, off, dispatcher } = setup()
    expect(off()).toEqual([true, true])
    for (const gain of [0.9, 0.7, 0.5]) expect(level('a', gain).ok).toBe(true)
    expect(levels()).toEqual([0.5, 1])
    await press('undo')
    expect(levels()).toEqual([1, 1])
    expect(off()).toEqual([true, false])
    await press('redo')
    expect(levels()).toEqual([0.5, 1])
    expect(dispatcher.history().done).toEqual(['Change the loudness'])
  })

  it('has a step for each control, in the order they were used, and another once a control has rested', async () => {
    const { level, levels, press, dispatcher } = setup()
    level('a', 0.9); level('a', 0.8); level('b', 0.5); level('a', 0.7)
    await new Promise(resolve => setTimeout(resolve, REST * 3))
    level('a', 0.6)
    const seen = []
    for (let i = 0; i < 4; i++) { await press('undo'); seen.push(levels()) }
    expect(seen).toEqual([[0.7, 0.5], [0.8, 0.5], [0.8, 1], [1, 1]])
    expect(dispatcher.canUndo()).toBe(false)
  })
})
