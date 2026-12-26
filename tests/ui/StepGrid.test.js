// tests/ui/StepGrid.test.js
import { describe, it, expect } from 'vitest'
import { parseHTML } from 'linkedom'
import { createStepGrid } from '../../src/ui/StepGrid.js'

const across = [{ name: 'Kick' }, { name: 'Hat' }]
function setup (state) {
  const { document, Event } = parseHTML('<body></body>')
  const calls = []
  const grid = createStepGrid(document, { onToggle: (c, s) => calls.push([c, s]), onBack: () => calls.push('back'), onSurprise: () => calls.push('surprise') })
  document.body.append(grid.element)
  grid.show('Drums')
  const full = { bars: 2, stepsPerBar: 4, step: 0.5, on: new Set(['0:0', '1:5']), others: 0, ...state }
  grid.draw(full, across)
  const click = b => b.dispatchEvent(new Event('click', { bubbles: true }))
  const cells = () => [...document.querySelectorAll('.steps button')]
  const on = () => cells().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.getAttribute('aria-label'))
  return { document, Event, grid, full, calls, click, cells, on, bar: i => document.querySelectorAll('.beat-bars button')[i] }
}

describe('the grid of a beat', () => {
  it('says each square by its drum and beat, and marks those that are on by more than a colour', () => {
    const { cells, on } = setup()
    expect(cells().map(b => b.getAttribute('aria-label')).slice(0, 4)).toEqual(['Kick, beat 1', 'Hat, beat 1', 'Kick, beat 1 and a half', 'Hat, beat 1 and a half'])
    expect(on()).toEqual(['Kick, beat 1'])
    expect(cells()[0].textContent).not.toBe('')
  })

  it('shows one bar, and presses in the second count from the start', () => {
    const { click, bar, on, cells, calls } = setup()
    click(bar(1))
    expect(on()).toEqual(['Hat, beat 1 and a half'])
    click(cells()[0])
    expect(calls).toEqual([[0, 4]])
  })

  it('offers a surprise, but not over notes it does not show', () => {
    const { document, grid, full, click, calls } = setup()
    const button = document.getElementById('beat-surprise')
    click(button)
    expect([calls, button.hidden]).toEqual([['surprise'], false])
    grid.draw({ ...full, others: 1 }, across)
    expect(button.hidden).toBe(true)
  })

  it('keeps the squares, and so the focus, when it is drawn again', () => {
    const { grid, full, cells } = setup()
    const before = cells()
    grid.draw({ ...full, on: new Set() }, across)
    expect(cells().every((b, i) => b === before[i])).toBe(true)
  })

  it('is one stop for Tab, and moves by the arrows without leaving', () => {
    const { cells, document, Event } = setup()
    const stops = () => cells().map((b, i) => (b.getAttribute('tabindex') === '0' ? i : null)).filter(i => i !== null)
    expect(stops()).toEqual([0])
    const key = (i, name) => { const e = new Event('keydown', { bubbles: true, cancelable: true }); e.key = name; cells()[i].dispatchEvent(e) }
    key(0, 'ArrowDown'); expect(stops()).toEqual([2])
    key(2, 'ArrowRight'); expect(stops()).toEqual([3])
    key(3, 'ArrowRight'); key(1, 'ArrowUp'); expect(stops()).toEqual([3])
    expect(document.querySelectorAll('.steps').length).toBe(1)
  })

  it('lights the step that sounds only in the bar that is shown, and says what it does not draw', () => {
    const { grid, full, document, click, bar } = setup({ others: 3 })
    const lit = () => [...document.querySelectorAll('.steps tbody tr')].findIndex(r => r.classList.contains('now'))
    grid.now(1); expect(lit()).toBe(1)
    grid.now(6); expect(lit()).toBe(-1)
    click(bar(1)); grid.now(6); expect(lit()).toBe(2)
    grid.now(null); expect(lit()).toBe(-1)
    const said = document.querySelector('.note')
    expect([said.hidden, said.textContent]).toEqual([false, '3 more sounds here came from the studio. They play too.'])
    grid.draw({ ...full, others: 0 }, across); expect(said.hidden).toBe(true)
  })
})
