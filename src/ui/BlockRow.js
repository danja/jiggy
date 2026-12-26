// src/ui/BlockRow.js
//
// The song as a row of blocks to press, and what can be done with the one that is chosen. No dragging: a block is moved by two buttons. What cannot be done,
// as moving the first one left, has no button.

/** `onChoose(id)`, and `onDo(what, id)` with what being again, copy, left, right or remove. */
export function createBlockRow (document, { onChoose, onDo }) {
  const element = document.createElement('div')
  element.className = 'blocks'
  const list = document.createElement('ol')
  const actions = document.createElement('div')
  actions.className = 'block-actions'
  actions.setAttribute('role', 'group')
  const press = (id, words, run) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.id = id
    b.textContent = words
    b.addEventListener('click', run)
    return b
  }
  let chosen = null
  const buttons = Object.fromEntries([['again', 'Same again'], ['copy', 'Copy to change'], ['left', 'Move left'], ['right', 'Move right'], ['remove', 'Take out']]
    .map(([what, words]) => [what, press(`block-${what}`, words, () => onDo(what, chosen))]))
  actions.append(...Object.values(buttons))
  element.append(list, actions)
  let lit = null

  const nth = i => list.children[i]?.firstChild
  return {
    element,
    /** `blocks` as readBlocks gives them, and the id of the chosen one. */
    draw (blocks, id) {
      chosen = id
      while (list.children.length > blocks.length) list.lastChild.remove()
      while (list.children.length < blocks.length) {
        const li = document.createElement('li')
        const b = press('', '', () => onChoose(b.dataset.block))
        li.append(b)
        list.append(li)
      }
      blocks.forEach((block, i) => {
        const b = nth(i)
        b.dataset.block = block.id
        b.id = `block-at-${i + 1}`
        b.textContent = block.letter
        b.setAttribute('aria-pressed', String(block.id === id))
        b.setAttribute('aria-label', `${block.letter}, block ${i + 1} of ${blocks.length}`)
      })
      const at = blocks.findIndex(b => b.id === id)
      actions.setAttribute('aria-label', `What to do with block ${at + 1}, ${blocks[at].letter}`)
      const focused = Object.values(buttons).find(b => b === document.activeElement)
      buttons.left.hidden = at === 0
      buttons.right.hidden = at === blocks.length - 1
      buttons.remove.hidden = blocks.length === 1
      // The button just pressed may have gone, and the focus must not go with it.
      if (focused?.hidden) nth(at).focus()
    },
    /** Mark the block that is playing, by its place, or none for null. */
    now (index) {
      if (lit === index) return
      for (const [i, on] of [[lit, false], [index, true]]) if (i !== null) nth(i)?.classList.toggle('now', on)
      lit = index
    }
  }
}
