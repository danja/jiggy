// tests/ui/BlockRow.test.js
import { describe, it, expect } from 'vitest'
import { parseHTML } from 'linkedom'
import { createBlockRow } from '../../src/ui/BlockRow.js'

function setup (letters = 'AAB', chosen = 0) {
  const { document, Event } = parseHTML('<body></body>')
  const calls = []
  const row = createBlockRow(document, { onChoose: id => calls.push(id), onDo: (what, id) => calls.push([what, id]) })
  document.body.append(row.element)
  const draw = (l, i) => row.draw([...l].map((letter, n) => ({ id: `r${n}`, letter })), `r${i}`)
  draw(letters, chosen)
  const blocks = () => [...document.querySelectorAll('ol button')]
  return { document, row, calls, draw, blocks, click: b => b.dispatchEvent(new Event('click')), offered: () => [...document.querySelectorAll('.block-actions button')].filter(b => !b.hidden).map(b => b.textContent) }
}

describe('the row of blocks', () => {
  it('says each by its letter and place, and which is chosen', () => {
    const { blocks, click, calls } = setup()
    expect(blocks().map(b => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])).toEqual([
      ['A', 'A, block 1 of 3', 'true'], ['A', 'A, block 2 of 3', 'false'], ['B', 'B, block 3 of 3', 'false']])
    click(blocks()[2])
    expect(calls).toEqual(['r2'])
  })

  it('offers only what can be done with the chosen one', () => {
    const { offered, draw, document, click, calls } = setup()
    expect(offered()).toEqual(['Same again', 'Copy to change', 'Move right', 'Take out'])
    draw('AAB', 1)
    expect(offered()).toHaveLength(5)
    draw('AAB', 2)
    expect(offered()).not.toContain('Move right')
    click(document.getElementById('block-remove'))
    expect(calls).toEqual([['remove', 'r2']])
    draw('A', 0)
    expect(offered()).toEqual(['Same again', 'Copy to change'])
  })

  it('keeps its buttons when drawn again, and marks the one that plays', () => {
    const { blocks, draw, row } = setup()
    const [first] = blocks()
    row.now(2)
    draw('AABA', 0)
    expect(blocks()[0]).toBe(first)
    row.now(3)
    expect(blocks().map(b => b.classList.contains('now'))).toEqual([false, false, false, true])
    draw('AA', 0)
    row.now(null)
    expect(blocks()).toHaveLength(2)
  })
})
