// src/ui/StepGrid.js
//
// The notes of a part as a table of squares to press: the drums or notes across, and time going down, a bar at a time. That way round each square is a finger wide on
// the narrowest phone, and nothing scrolls sideways. Drawn in place, so the square just pressed keeps the focus.
import { cellKey } from '../model/StepPattern.js'

const MOVES = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }

/** `onToggle(column, step)` with the step counted from the start of the pattern. `onSurprise()` asks for other notes, and is not offered over notes the grid does not show. */
export function createStepGrid (document, { onToggle, onBack, onSurprise }) {
  const make = (tag, className, text = '') => { const e = document.createElement(tag); if (className) e.className = className; e.textContent = text; return e }
  const press = (words, run) => { const b = make('button', '', words); b.type = 'button'; b.addEventListener('click', run); return b }

  const element = make('section', 'beat')
  element.id = 'beat'
  element.hidden = true
  element.setAttribute('aria-labelledby', 'beat-title')
  const title = make('h2')
  title.id = 'beat-title'
  title.tabIndex = -1
  const head = make('div', 'beat-head')
  const back = press('Done', () => onBack())
  back.id = 'beat-back'
  head.append(title, back)
  const bars = make('div', 'beat-bars')
  bars.setAttribute('role', 'group')
  bars.setAttribute('aria-label', 'Which bar')
  const mount = make('div')
  const others = make('p', 'note')
  const surprise = press('Surprise me', () => onSurprise())
  surprise.id = 'beat-surprise'
  element.append(head, bars, mount, others, surprise)

  let state = null
  let columns = []
  let shape = null
  let bar = 0
  // [row][column], the rows of the bar on the screen.
  let cells = []
  let rows = []
  let lit = null
  const position = (row, state) => {
    const beat = row * state.step
    const [whole, part] = [Math.floor(beat) + 1, beat % 1]
    return { short: part === 0 ? String(whole) : '', said: `beat ${whole}${{ 0: '', 0.25: ' and a quarter', 0.5: ' and a half', 0.75: ' and three quarters' }[part]}` }
  }

  function build () {
    lit = null
    bars.hidden = state.bars === 1
    bars.replaceChildren(...Array.from({ length: state.bars }, (_, i) => press(`Bar ${i + 1}`, () => { bar = i; draw() })))
    const table = make('table', 'steps')
    const top = make('tr')
    top.append(make('td', 'step-name'), ...columns.map(c => { const th = make('th', '', c.name); th.scope = 'col'; return th }))
    cells = []
    rows = Array.from({ length: state.stepsPerBar }, (_, row) => {
      const { short } = position(row, state)
      const tr = make('tr', short ? 'on-beat' : '')
      const name = make('th', 'step-name', short)
      name.scope = 'row'
      cells.push(columns.map((_, column) => press('', () => onToggle(column, bar * state.stepsPerBar + row))))
      tr.append(name, ...cells[row].map(b => { const td = make('td'); td.append(b); return td }))
      return tr
    })
    const [thead, tbody] = [make('thead'), make('tbody')]
    thead.append(top)
    tbody.append(...rows)
    table.append(thead, tbody)
    // One stop for Tab, and the arrows inside, as in any grid of controls.
    table.addEventListener('keydown', event => {
      const move = MOVES[event.key]
      const row = cells.findIndex(r => r.includes(event.target))
      if (!move || row < 0) return
      event.preventDefault()
      const next = cells[row + move[1]]?.[cells[row].indexOf(event.target) + move[0]]
      if (next) { stopAt(next); next.focus() }
    })
    table.addEventListener('focusin', event => { if (cells.some(r => r.includes(event.target))) stopAt(event.target) })
    mount.replaceChildren(table)
    stopAt(cells[0][0])
  }
  const stopAt = cell => { for (const b of cells.flat()) b.setAttribute('tabindex', b === cell ? '0' : '-1') }

  function draw () {
    [...bars.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === bar)))
    cells.forEach((line, row) => line.forEach((b, column) => {
      const on = state.on.has(cellKey(column, bar * state.stepsPerBar + row))
      b.setAttribute('aria-pressed', String(on))
      // A mark as well as a colour.
      b.textContent = on ? '●' : ''
      b.setAttribute('aria-label', `${columns[column].name}, ${position(row, state).said}`)
    }))
    surprise.hidden = state.others > 0
    others.hidden = state.others === 0
    others.textContent = `${state.others} more ${state.others === 1 ? 'sound' : 'sounds'} here came from the studio. They play too.`
    light(null)
  }

  function light (row) {
    if (lit === row) return
    rows[lit]?.classList.remove('now')
    rows[row]?.classList.add('now')
    lit = row
  }

  return {
    element,
    show (label) { title.textContent = label; bar = 0; shape = null; element.hidden = false },
    /** `next` as stepsOf gives it, and the columns as `{ name }`. */
    draw (next, across) {
      state = next
      columns = across
      const wanted = [next.bars, next.stepsPerBar, next.step, ...across.map(c => c.name)].join()
      if (shape !== wanted) { shape = wanted; bar = Math.min(bar, next.bars - 1); build() }
      draw()
    },
    /** Mark the step that sounds, counted from the start of the pattern, or none for null. */
    now (step) { light(step !== null && state && Math.floor(step / state.stepsPerBar) === bar ? step % state.stepsPerBar : null) },
    hide () { element.hidden = true },
    focus () { title.focus({ preventScroll: true }); document.getElementById('now').scrollIntoView() }
  }
}
