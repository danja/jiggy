// tests/web/SongKey.test.js
//
// The key and the sounds of the parts on the simple page, over a real dispatcher, with an instrument that says only what is asked of it.
import { describe, it, expect } from 'vitest'
import { parseHTML } from 'linkedom'
import { Project } from '../../src/model/Project.js'
import { OpDispatcher } from '../../src/ops/OpDispatcher.js'
import { PARTS, phraseOf } from '../../src/model/SongParts.js'
import { createSongKey } from '../../web/app/SongKey.js'
import { createPartSounds } from '../../web/app/PartSounds.js'

const C = { root: 0, scale: 'major' }
const BASS = PARTS.find(p => p.name === 'Bass')
const pulse = { roles: ['x/Instrument'], ports: [['waveform', 0], ['cutoff', 6000], ['attack', 5], ['release', 200]].map(([symbol, defaultValue]) => ({ symbol, defaultValue })) }

function setup ({ key = C, plugin = 'pulse' } = {}) {
  const { document, Event } = parseHTML('<div id="key"><select id="key-root"></select><button id="key-major"></button><button id="key-minor"></button></div>')
  const project = new Project()
  project.apply([
    { op: 'addTrack', id: 't' }, { op: 'addNode', id: 'n', track: 't', pluginIri: `https://x.test/plugins/${plugin}/` }, { op: 'setTrack', id: 't', midiInput: 'n' },
    { op: 'addTrack', id: 'd' }, { op: 'addNode', id: 'kit', track: 'd', pluginIri: 'https://x.test/plugins/drumkit/' }, { op: 'setTrack', id: 'd', midiInput: 'kit' },
    { op: 'addClip', id: 'c', track: 't', kind: 'midi', startBeat: 0, lengthBeats: 8, notes: phraseOf(BASS, C, 8) },
    { op: 'addClip', id: 'k', track: 'd', kind: 'midi', startBeat: 0, lengthBeats: 8, notes: [{ startBeat: 0, lengthBeats: 1, pitch: 36, velocity: 90 }] },
    { op: 'setKey', key }
  ])
  const d = new OpDispatcher({ project, engine: null })
  d.engineNode = id => ({ profile: id === 'kit' ? { roles: ['x/DrumInstrument'], ports: [] } : pulse })
  d.setParameter = (node, symbol, value) => d.apply([{ op: 'setSetting', node, symbol, value }])
  const logs = []
  const played = []
  const ctx = {
    document, $: id => document.getElementById(id), log: (m, kind) => logs.push([kind, m]), dispatcher: d,
    history: { edit: (k, label, fn) => fn(d) }, transport: { playing: () => false, play: async () => { played.push(1) } }
  }
  const songKey = createSongKey(ctx)
  songKey.draw()
  const root = document.getElementById('key-root')
  const to = value => { [...root.options].find(o => o.value === String(value)).selected = true; root.dispatchEvent(new Event('change')) }
  const press = id => { document.getElementById(id).dispatchEvent(new Event('click')); songKey.draw() }
  const pressed = () => ['major', 'minor'].map(k => document.getElementById(`key-${k}`).getAttribute('aria-pressed'))
  return { d, document, songKey, to, press, pressed, logs, played, sounds: createPartSounds(ctx, { beats: { offers: id => (id === 't' ? { part: BASS } : null) } }), lowest: id => Math.min(...d.project.clip(id).notes.map(n => n.pitch)) }
}

describe('the key of a song on the simple page', () => {
  it('moves the notes and not the drums, and one undo takes back both', async () => {
    const { d, to, lowest } = setup()
    to(5)
    expect([d.project.key, lowest('c'), lowest('k')]).toEqual([{ root: 5, scale: 'major' }, 41, 36])
    await d.undo()
    expect([d.project.key, lowest('c')]).toEqual([C, 36])
    await d.redo()
    expect([d.project.key, lowest('c')]).toEqual([{ root: 5, scale: 'major' }, 41])
  })

  it('is happy or sad, says which, and leaves a scale from the studio alone until it is asked', () => {
    const { d, press, pressed } = setup({ key: { root: 0, scale: 'dorian' } })
    expect(pressed()).toEqual(['false', 'true'])
    press('key-minor')
    expect(d.project.key.scale).toBe('dorian')
    press('key-major')
    expect([d.project.key.scale, pressed()]).toEqual(['major', ['true', 'false']])
  })

  it('is not there for a song that states none', () => {
    const { d, songKey, document } = setup()
    d.apply([{ op: 'setKey', key: null }])
    songKey.draw()
    expect(document.getElementById('key').hidden).toBe(true)
  })

  it('says that a recording does not follow, and shows the old key where it is refused', () => {
    const { d, to, logs, document } = setup()
    d.apply([{ op: 'addClip', track: 'd', kind: 'audio', source: 'urn:v', startBeat: 0, lengthBeats: 4 }])
    to(2)
    expect(logs.at(-1)[1]).toMatch(/recording stays/)
    d.apply([{ op: 'setClip', id: 'c', locked: true }])
    to(7)
    expect([logs.at(-1)[0], d.project.key.root, document.getElementById('key-root').value]).toEqual(['error', 2, '2'])
  })
})

describe('the sounds of a part', () => {
  it('are read from its settings, and one leaves nothing of the last behind', async () => {
    const { d, sounds, played } = setup()
    const on = () => sounds.offers('t').filter(s => s.on).map(s => s.name)
    expect([sounds.offers('t').map(s => s.name), on()], 'as the plugin came, which is none of them').toEqual([BASS.sounds.map(s => s.name), []])
    sounds.choose('t', 'Robot')
    expect([on(), d.project.node('n').settings.get('cutoff'), played.length]).toEqual([['Robot'], 5000, 1])
    sounds.choose('t', 'Warm')
    expect([on(), Object.fromEntries(d.project.node('n').settings)]).toEqual([['Warm'], BASS.sounds[0].settings])
    d.setParameter('n', 'cutoff', 901)
    expect(on()).toEqual([])
  })

  it('are not offered for another instrument, whose settings they are not, or for a track that is no part', () => {
    expect(setup({ plugin: 'cascade' }).sounds.offers('t')).toEqual([])
    expect(setup().sounds.offers('d')).toEqual([])
  })
})
