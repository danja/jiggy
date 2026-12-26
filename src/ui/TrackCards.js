// src/ui/TrackCards.js
//
// The simple page's view of a piece: one card per track, each with a big On and
// Off, its loudness, and "Change the sound", which takes you to the rack for that track
// (src/ui/SoundRack.js). Plain words, large targets, and everything else one step away.
//
// A card is kept and updated in place, like a track header: a slider being dragged must
// not be taken out of the page by the redraw every edit causes.
import { decibels } from './Strip.js'
import { iconElement } from './Icons.js'

const PICTURES = { drums: 'partDrums', bass: 'partBass', chords: 'partChords', tune: 'partTune', voice: 'mic' }

/** The picture of a part in its colour, beside its name and never in place of it. */
export function partPicture (document, part) {
  const picture = document.createElement('span')
  picture.className = 'part'
  picture.dataset.part = part
  picture.append(iconElement(document, PICTURES[part]))
  return picture
}

export function createTrackCards (document, { onSwitch, onLevel, onOpen, onBeat }) {
  for (const [name, fn] of Object.entries({ onSwitch, onLevel, onOpen, onBeat })) {
    if (typeof fn !== 'function') throw new Error(`createTrackCards needs ${name}`)
  }
  const element = document.createElement('ul')
  element.className = 'cards'
  const kept = new Map()

  function make (card) {
    const li = document.createElement('li')
    li.className = 'card'
    li.id = `card-${card.id}`

    const head = document.createElement('div')
    head.className = 'card-head'
    const title = document.createElement('h3')
    const power = document.createElement('button')
    power.type = 'button'
    power.className = 'switch'
    power.id = `switch-${card.id}`
    power.addEventListener('click', () => onSwitch(card.id, power.getAttribute('aria-pressed') !== 'true'))
    const picture = document.createElement('span')
    head.append(picture, title, power)

    const loud = document.createElement('label')
    loud.className = 'loud'
    const loudText = document.createElement('span')
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.min = '0'
    slider.max = '2'
    slider.step = '0.01'
    slider.id = `loud-${card.id}`
    const loudValue = document.createElement('span')
    loudValue.className = 'value'
    loud.append(loudText, slider, loudValue)
    // Change the sound takes you to the rack for this track (src/ui/SoundRack.js), a screen of its own.
    const open = document.createElement('button')
    open.type = 'button'
    open.className = 'card-open'
    open.id = `open-${card.id}`
    open.addEventListener('click', () => onOpen(card.id))
    // Its beat as a grid, on the tracks that have one the page can draw.
    const beat = document.createElement('button')
    beat.type = 'button'
    beat.className = 'card-beat'
    beat.id = `beat-${card.id}`
    beat.addEventListener('click', () => onBeat(card.id))
    const note = document.createElement('p')
    note.className = 'note'
    note.textContent = 'These notes were made in the studio. They play as they are.'
    li.append(head, loud, beat, note, open)

    const entry = { li, picture, part: null, title, power, slider, loudText, loudValue, open, beat, note }
    slider.addEventListener('input', () => { showLevel(entry, Number(slider.value)); onLevel(card.id, Number(slider.value)) })
    return entry
  }

  const showLevel = (entry, n) => {
    entry.loudValue.textContent = `${decibels(n)} dB`
    entry.slider.setAttribute('aria-valuetext', `${decibels(n)} decibels`)
  }

  return {
    element,
    /**
     * `cards`: `{ id, label, on, level, part, beat }` in the order to show; `part` is which picture it has, or null for none; `beat` is what its notes are called where the page can draw them, 'studio' where it
     * cannot, or null where there are none (web/app/Beat.js).
     */
    draw (cards) {
      for (const id of [...kept.keys()]) {
        if (!cards.some(c => c.id === id)) { kept.get(id).li.remove(); kept.delete(id) }
      }
      for (const card of cards) {
        let entry = kept.get(card.id)
        if (!entry) { entry = make(card); kept.set(card.id, entry) }
        entry.title.textContent = card.label
        entry.picture.hidden = card.part === null
        if (card.part !== entry.part && card.part !== null) {
          const picture = partPicture(document, card.part)
          entry.picture.replaceWith(picture)
          entry.picture = picture
        }
        entry.part = card.part
        entry.power.textContent = card.on ? 'On' : 'Off'
        entry.power.setAttribute('aria-pressed', String(card.on))
        entry.power.setAttribute('aria-label', `${card.label}: ${card.on ? 'on. Press to turn it off' : 'off. Press to turn it on'}`)
        entry.loudText.textContent = 'Loudness '
        entry.slider.setAttribute('aria-label', `Loudness of ${card.label}`)
        if (document.activeElement !== entry.slider) entry.slider.value = String(card.level)
        showLevel(entry, card.level)
        entry.li.classList.toggle('off', !card.on)
        entry.beat.hidden = !card.beat || card.beat === 'studio'
        entry.note.hidden = card.beat !== 'studio'
        entry.beat.textContent = `Change the ${card.beat}`
        entry.beat.setAttribute('aria-label', `${card.label}: Change the ${card.beat}`)
        entry.open.textContent = 'Change the sound'
        entry.open.setAttribute('aria-label', `Change the sound of ${card.label}`)
      }
      // Only when the order differs. Putting an element back where it already is still
      // takes it out of the page for a moment, which drops the focus from a knob being
      // turned: one nudge with an arrow key and then nothing (CLAUDE.md, the focus rule).
      const wanted = cards.map(c => kept.get(c.id).li)
      const current = [...element.children]
      if (current.length !== wanted.length || current.some((li, i) => li !== wanted[i])) element.replaceChildren(...wanted)
    }
  }
}
