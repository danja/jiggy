// web/app/SongKey.js
//
// The key of the song on the simple page: which note it starts from, and Happy or Sad for major or minor. The notes go with it (src/model/KeyChange.js), in one step to undo. A song
// that does not say its key has no control for it, since what to move the notes from is not known.
import { KEY_NAMES } from '../../src/model/Scale.js'
import { kindOf } from '../../src/model/SongParts.js'
import { describeKeyChange } from '../../src/model/KeyChange.js'

export function createSongKey (ctx) {
  const { document, $, log } = ctx
  const root = $('key-root')
  const moods = { major: $('key-major'), minor: $('key-minor') }
  root.append(...KEY_NAMES.map((name, i) => {
    const option = document.createElement('option')
    option.value = String(i)
    option.textContent = name
    return option
  }))

  /** Pitches, and not drums. An instrument that could not be loaded does not say, and is left alone. */
  function tuned (trackId) {
    const input = ctx.dispatcher.project.track(trackId).midiInput
    const profile = input && ctx.dispatcher.engineNode(input)?.profile
    return Boolean(profile) && !profile.roles.some(role => role.endsWith('/DrumInstrument'))
  }

  function change (key) {
    const { project } = ctx.dispatcher
    try {
      const changes = describeKeyChange(project, key, tuned)
      const result = ctx.history.edit(`key ${key.root} ${key.scale}`, 'Change the key', d => d.apply(changes))
      if (!result.ok) throw new Error(result.message)
      if (project.clips.some(c => c.kind === 'audio')) log('The instruments are in another key. Your recording stays as you made it.')
    } catch (error) {
      log(error.message, 'error')
      draw()
    }
  }

  function draw () {
    const { key } = ctx.dispatcher.project
    $('key').hidden = key === null
    if (key === null) return
    ;[...root.options].find(option => option.value === String(key.root)).selected = true
    for (const [kind, button] of Object.entries(moods)) button.setAttribute('aria-pressed', String(kindOf(key) === kind))
  }

  root.addEventListener('change', () => change({ root: Number(root.value), scale: ctx.dispatcher.project.key.scale }))
  for (const [kind, button] of Object.entries(moods)) {
    button.addEventListener('click', () => {
      const { key } = ctx.dispatcher.project
      // Pressed again it stays: a scale from the studio is not made plain by it.
      if (kindOf(key) !== kind) change({ root: key.root, scale: kind })
    })
  }
  return { draw }
}
