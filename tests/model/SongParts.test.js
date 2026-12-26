// tests/model/SongParts.test.js
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PARTS, partOf, phraseOf, surprise } from '../../src/model/SongParts.js'
import { SCALE_NAMES, inScale } from '../../src/model/Scale.js'
import { stepsOf } from '../../src/model/StepPattern.js'

const part = name => PARTS.find(p => p.name === name)
const C = { root: 0, scale: 'major' }
const clipOf = notes => ({ id: 'c', kind: 'midi', startBeat: 0, lengthBeats: 32, loopBeats: 8, notes })
const which = (notes, over) => partOf(clipOf(notes), { drums: false, label: 'x', key: C, beatsPerBar: 4, ...over })?.name ?? null

describe('the parts of a song', () => {
  it('have the notes and chords of the key across', () => {
    const names = (name, key) => part(name).layout(key).columns.map(c => c.name)
    expect(names('Tune', C)).toEqual(['C', 'D', 'E', 'G', 'A'])
    expect(names('Chords', C)).toEqual(['C', 'Dm', 'F', 'G', 'Am'])
    expect(names('Tune', { root: 9, scale: 'minor' })).toEqual(['A', 'C', 'D', 'E', 'G'])
    expect(names('Chords', { root: 9, scale: 'dorian' })).toEqual(['Am', 'C', 'Dm', 'Em', 'F'])
  })

  it('stay in the key wherever the scale is the plain major or minor, on any root', () => {
    for (const scale of ['major', 'minor']) {
      for (let root = 0; root < 12; root++) {
        for (const p of PARTS.slice(1)) for (const { pitches } of p.layout({ root, scale }).columns) for (const pitch of pitches) expect(inScale(pitch, root, scale), `${p.name} ${pitch}`).toBe(true)
      }
    }
  })

  it('begin with a phrase their own grid draws whole, in every scale, and are known again by it', () => {
    for (const scale of SCALE_NAMES) {
      for (const p of PARTS) {
        const key = { root: 11, scale }
        const notes = phraseOf(p, key, 8)
        expect(stepsOf(clipOf(notes), { beatsPerBar: 4, layout: p.layout(key) })).toMatchObject({ others: 0, step: p.layout(key).step })
        expect(which(notes, { key, drums: p.name === 'Drums' })).toBe(p.name)
      }
    }
    // Two bars of three.
    expect(phraseOf(part('Chords'), C, 6).every(n => n.startBeat + n.lengthBeats <= 6)).toBe(true)
  })

  it('have other phrases, each drawn whole by the grid, and never the one that is there', () => {
    for (const p of PARTS) {
      const seen = new Set()
      let now = []
      const count = p.others.length + 1
      expect(count).toBeGreaterThan(4)
      for (let i = 0; i < count; i++) {
        const notes = surprise(p, C, 8, [], () => i / count)
        expect(stepsOf(clipOf(notes), { beatsPerBar: 4, layout: p.layout(C) }), `${p.name} ${i}`).toMatchObject({ others: 0, step: p.layout(C).step, bars: 2 })
        expect(new Set(notes.map(n => `${n.startBeat} ${n.pitch}`)).size, `${p.name} ${i} says nothing twice`).toBe(notes.length)
        seen.add(JSON.stringify(notes))
        for (const r of [0, 0.5, 0.999]) expect(surprise(p, C, 8, [...notes].reverse(), () => r)).not.toEqual(notes)
        now = notes
      }
      expect(seen.size).toBe(count)
      // One note at a time where the part has one.
      if (p.layout(C).oneAtATime) for (const q of p.others.map(o => [...o].sort((a, b) => a[1] - b[1]))) q.forEach(([, at, long], i) => expect(at + long).toBeLessThanOrEqual(q[i + 1]?.[1] ?? 8))
      expect(now.length).toBeGreaterThan(0)
    }
  })

  it('are told apart by the name of the track where the notes do not say, and are none where no grid has any of them', () => {
    expect(which([], { label: 'Bass' })).toBe('Bass')
    expect(which([], { label: 'Chords' })).toBe('Chords')
    expect(which([{ startBeat: 0, lengthBeats: 1, pitch: 73, velocity: 90 }])).toBeNull()
    expect(which(phraseOf(part('Tune'), C, 8), { label: 'Bass' })).toBe('Tune')
    expect(which([], { key: null })).toBeNull()
    expect(which([], { key: null, drums: true })).toBe('Drums')
  })

  it('name plugins that are here and settings they have, inside their range', () => {
    for (const { plugin, sounds } of PARTS) {
      const profile = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../plugins', plugin, 'profile.json'), 'utf8'))
      for (const [symbol, value] of sounds.flatMap(s => Object.entries(s.settings))) {
        const port = profile.ports.find(p => p.symbol === symbol)
        expect(port, `${plugin} ${symbol}`).toBeDefined()
        expect(value >= port.minimum && value <= port.maximum, `${plugin} ${symbol} ${value}`).toBe(true)
      }
    }
  })
})
