// tests/web/PhoneKeeps.test.js
//
// Every bundled piece opened as the simple page opens it, one thing in it changed by the page's own code, and saved: all that was not touched is the same as before
// (docs/phone-songs.md). Where the page can put no notes in, the loudness of a track is changed.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseHTML } from 'linkedom'
import { parseText } from '../../src/rdf/parse.js'
import { readProject } from '../../src/rdf/ProjectReader.js'
import { Project } from '../../src/model/Project.js'
import { OpDispatcher } from '../../src/ops/OpDispatcher.js'
import { readBlocks } from '../../src/model/SongBlocks.js'
import { copyBlock, removeBlock } from '../../src/ops/BlockEdits.js'
import { createBeat } from '../../web/app/Beat.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const pieces = [...readdirSync(resolve(root, 'web/presets')).filter(f => f.endsWith('.ttl')).map(f => `presets/${f}`), 'new-song.ttl']

async function open (file) {
  const project = new Project()
  const { changes } = readProject(await parseText(readFileSync(resolve(root, 'web', file), 'utf8'), `https://site.test/${file}`))
  project.apply(changes)
  // Most say no key, and the grids of notes go by one. The page would leave those alone.
  if (project.key === null) project.apply([{ op: 'setKey', key: { root: 0, scale: 'major' } }])
  const d = new OpDispatcher({ project, engine: null })
  // The profile the page would have asked the plugin for: a drum kit says so, and nothing else about it is used here.
  d.engineNode = id => ({ profile: { roles: /drum/i.test(project.node(id).pluginIri) ? ['x/DrumInstrument'] : [] } })
  return d
}
/** The session as text for each thing in it, by id, so that a difference names what differs. */
const things = d => {
  const { project } = d
  return new Map([...project.tracks, ...project.nodes, ...project.connections, ...project.clips, ...project.markers, ...project.regions, ...project.envelopes].map(x => [x.id, JSON.stringify(x, (_, v) => (v instanceof Map ? [...v] : v))]))
}
const changed = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter(id => before.get(id) !== after.get(id)).sort()

describe('a piece changed on the phone', () => {
  it('has bundled pieces to try', () => { expect(pieces.length).toBeGreaterThan(5) })

  let drawn = 0
  it.each(pieces)('%s keeps all that was not touched', async file => {
    const d = await open(file)
    const { document } = parseHTML('<body></body>')
    const blocks = { read: () => readBlocks(d.project), current: () => readBlocks(d.project)?.[0] ?? null }
    const beat = createBeat({ document, log: m => { throw new Error(m) }, dispatcher: d, transport: { playing: () => true }, history: { edit: (key, label, fn) => fn(d) } }, { blocks, onBack () {} })
    const before = things(d)
    const track = d.project.tracks.find(t => beat.offers(t.id)?.part)
    if (track) {
      drawn++
      beat.show(track.id, 'x')
      const touched = d.project.clips.filter(c => c.track === track.id).map(c => c.id)
      const at = blocks.current()
      const expected = at ? d.project.clips.filter(c => c.track === track.id && blocks.read().some(b => at.same.includes(b.id) && Math.abs(b.startBeat - c.startBeat) < 1e-6)).map(c => c.id) : touched
      document.body.append(beat.element)
      const square = document.querySelector('.steps button')
      square.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }))
      expect(changed(before, things(d))).toEqual(expected.sort())
    } else {
      const [first] = d.project.tracks
      expect(d.setTrackChannel(first.id, { gain: 0.123 }).ok).toBe(true)
      expect(changed(before, things(d))).toEqual([first.id])
    }
    await d.undo()
    expect(changed(before, things(d)), 'and undo puts that back').toEqual([])

    if (readBlocks(d.project) === null) return
    const [{ id }] = readBlocks(d.project)
    const made = await d.grouped(async g => copyBlock(g, id), { label: 'x' })
    await d.grouped(async g => removeBlock(g, made), { label: 'x' })
    expect(changed(before, things(d)), 'a block put in and taken out leaves no trace').toEqual([])
  })

  it('is changed in the chosen block and in those that are the same one, and nowhere else, and a part with nothing there gets a clip', async () => {
    const d = await open('new-song.ttl')
    const track = d.project.tracks[0].id
    const { document } = parseHTML('<body></body>')
    let chosen = 1
    const read = () => readBlocks(d.project)
    const blocks = { read, current: () => read()[chosen] }
    const beat = createBeat({ document, log: m => { throw new Error(m) }, dispatcher: d, transport: { playing: () => true }, history: { edit: (key, label, fn) => fn(d) } }, { blocks, onBack () {}, random: () => 0 })
    document.body.append(beat.element)
    const row = () => read().map(b => b.letter).join('')
    const counts = () => read().map(b => d.project.clips.find(c => c.track === track && c.startBeat === b.startBeat)?.notes.length ?? null)
    const click = words => [...document.querySelectorAll('button')].find(b => [b.textContent, b.getAttribute('aria-label')].includes(words)).dispatchEvent(new document.defaultView.Event('click', { bubbles: true }))
    await d.grouped(async g => copyBlock(g, read()[0].id, { fresh: true }), { label: 'x' })
    expect(row()).toBe('ABAAA')
    const [had] = counts()
    beat.show(track, 'x')
    click('Clap, beat 2')
    expect(counts()).toEqual([had, had + 1, had, had, had])
    chosen = 2
    beat.update()
    click('Clap, beat 3')
    click('Clap, beat 4')
    expect([row(), counts()]).toEqual(['ABAAA', [had + 2, had + 1, had + 2, had + 2, had + 2]])

    chosen = 1
    const clip = d.project.clips.find(c => c.startBeat === 8)
    d.apply([{ op: 'removeClip', id: clip.id }])
    expect(beat.offers(track)?.part?.name).toBe('Drums')
    beat.update()
    expect(document.querySelectorAll('.steps [aria-pressed="true"]')).toHaveLength(0)
    click('Surprise me')
    expect(counts()[1]).toBeGreaterThan(5)
    expect(counts()[0]).toBe(had + 2)
  })

  // The new song is. The bundled tunes play longer patterns than the grid shows, so their notes are the studio's to change.
  it('was drawn by the grid for a song made on the phone', () => { expect(drawn).toBeGreaterThan(0) })
})
