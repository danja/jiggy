// tests/model/KeyChange.test.js
import { describe, it, expect } from 'vitest'
import { Project } from '../../src/model/Project.js'
import { PARTS, phraseOf, partOf } from '../../src/model/SongParts.js'
import { describeKeyChange } from '../../src/model/KeyChange.js'
import { stepsOf } from '../../src/model/StepPattern.js'

const C = { root: 0, scale: 'major' }
const part = name => PARTS.find(p => p.name === name)
function song (tracks, key = C) {
  const project = new Project()
  project.apply([{ op: 'setKey', key }, ...Object.entries(tracks).flatMap(([id, notes]) => [
    { op: 'addTrack', id, label: id }, { op: 'addClip', id: `c-${id}`, track: id, kind: 'midi', startBeat: 0, lengthBeats: 8, notes }
  ])])
  return project
}
const pitches = (project, id) => project.clip(`c-${id}`).notes.map(n => n.pitch)
const note = (pitch, startBeat = 0) => ({ startBeat, lengthBeats: 1, pitch, velocity: 90 })
const move = (project, to, tuned = () => true) => project.apply(describeKeyChange(project, to, tuned))

describe('a song put in another key', () => {
  it('has each part on the same squares of its grid, in every key', () => {
    for (const { name } of PARTS.slice(1)) {
      for (const to of [{ root: 0, scale: 'minor' }, { root: 7, scale: 'major' }, { root: 11, scale: 'minor' }]) {
        const p = part(name)
        const project = song({ [name]: phraseOf(p, C, 8) })
        const steps = key => stepsOf(project.clip(`c-${name}`), { beatsPerBar: 4, layout: p.layout(key) })
        const before = steps(C)
        move(project, to)
        expect([project.key, steps(to)], `${name} ${to.root} ${to.scale}`).toEqual([to, before])
        expect(partOf(project.clip(`c-${name}`), { drums: false, label: 'x', key: to, beatsPerBar: 4 }).name).toBe(name)
        move(project, C)
        expect(pitches(project, name), 'and is as it was when it comes back').toEqual(phraseOf(p, C, 8).map(n => n.pitch))
      }
    }
  })

  it('knows a note by the chord it is in', () => {
    // C major and then A minor, which share the C and the E.
    const project = song({ Chords: [...part('Chords').layout(C).columns[0].pitches.map(p => note(p)), ...part('Chords').layout(C).columns[4].pitches.map(p => note(p, 4))] })
    move(project, { root: 0, scale: 'minor' })
    expect(pitches(project, 'Chords')).toEqual([48, 51, 55, 56, 60, 63])
  })

  it('moves what no grid has by as much as the root, within the notes there are', () => {
    const project = song({ studio: [note(61), note(127, 1), note(13, 2)] })
    move(project, { root: 2, scale: 'major' })
    expect(pitches(project, 'studio')).toEqual([63, 117, 15])
  })

  it('leaves drums alone, and changes nothing where a clip is locked or no key is stated', () => {
    const project = song({ drums: [note(36)], studio: [note(61)] })
    move(project, { root: 2, scale: 'major' }, id => id !== 'drums')
    expect([pitches(project, 'drums'), pitches(project, 'studio')]).toEqual([[36], [63]])
    project.apply([{ op: 'setClip', id: 'c-studio', locked: true }])
    expect(() => describeKeyChange(project, C, () => true)).toThrow('locked')
    project.apply([{ op: 'setKey', key: null }])
    expect(() => describeKeyChange(project, C, () => false)).toThrow('does not say')
  })
})
