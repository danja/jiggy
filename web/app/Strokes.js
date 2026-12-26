// web/app/Strokes.js
//
// Undo for the simple page, where a step is what a person did and not what the page did. A slider makes an edit at every move, and each would be a step;
// here the moves of one control are one stroke, which ends when it rests, when another control is used or when Undo is pressed.
const REST_MS = 700

export function createStrokes (ctx, { restMs = REST_MS } = {}) {
  const { $, log } = ctx
  let open = null

  const updateButtons = () => {
    $('undo').disabled = !(open !== null || (ctx.dispatcher?.canUndo() ?? false))
    $('redo').disabled = open !== null || !(ctx.dispatcher?.canRedo() ?? false)
  }

  /** End the stroke, and wait until it is a step. */
  async function finish () {
    if (!open) return
    const { end, done, timer } = open
    open = null
    clearTimeout(timer)
    end()
    await done
    updateButtons()
  }

  /** Make an edit with `fn(dispatcher)`. The next with the same `key` belongs to the same step, and `label` is what the step is called. */
  function edit (key, label, fn) {
    if (open?.key !== key) {
      finish()
      const stroke = { key }
      stroke.done = ctx.dispatcher.grouped(d => new Promise(resolve => { Object.assign(stroke, { d, end: resolve }) }), { label })
      open = stroke
    }
    clearTimeout(open.timer)
    open.timer = setTimeout(finish, restMs)
    return fn(open.d)
  }

  async function step (back) {
    await finish()
    const result = await (back ? ctx.dispatcher.undo() : ctx.dispatcher.redo())
    updateButtons()
    if (result.ok) log(back ? 'Took back the last change.' : 'Put the change back.')
    else log(result.message, 'error')
  }

  function mount () {
    $('undo').addEventListener('click', () => step(true).catch(error => log(error.message, 'error')))
    $('redo').addEventListener('click', () => step(false).catch(error => log(error.message, 'error')))
    updateButtons()
  }

  return { edit, finish, updateButtons, mount }
}
