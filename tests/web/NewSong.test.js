// tests/web/NewSong.test.js
//
// What New song opens: an ordinary session that conforms, and a beat the grid draws whole. bin/check-songs.js opens it in a real browser.
import { describe, it, expect } from 'vitest'
import { Project } from '../../src/model/Project.js'
import { readBlocks, endOf } from '../../src/model/SongBlocks.js'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseText } from '../../src/rdf/parse.js'
import { readProject } from '../../src/rdf/ProjectReader.js'
import { shapeValidatorFromFile } from '../../src/validate/files.js'
import { PARTS } from '../../src/model/SongParts.js'
import { stepsOf } from '../../src/model/StepPattern.js'

const layout = PARTS[0].layout()

const root = resolve(import.meta.dirname, '../..')
const text = readFileSync(resolve(root, 'web/new-song.ttl'), 'utf8')
const parse = () => parseText(text, 'https://site.test/new-song.ttl')

describe('the start of a new song', () => {
  it('conforms to the shapes and has no title of its own', async () => {
    const report = await (await shapeValidatorFromFile(resolve(root, 'vocabs/shapes.ttl'))).validate(await parse())
    expect(report.violations.map(v => `${v.focusNode} ${v.path}: ${v.message}`)).toEqual([])
    expect(readProject(await parse()).label ?? null).toBeNull()
  })

  it('is four blocks that are one and the same, a beat the grid draws whole, and a loop as long as all of them', async () => {
    const { changes } = readProject(await parse())
    // Without a key no other part could be added.
    expect(changes.find(c => c.op === 'setKey')?.key).toEqual({ root: 0, scale: 'major' })
    const project = new Project()
    project.apply(changes)
    const blocks = readBlocks(project)
    expect(blocks.map(b => b.letter).join('')).toBe('AAAA')
    expect(blocks[0].same).toHaveLength(4)
    const clip = changes.find(c => c.op === 'addClip')
    expect(stepsOf(clip, { beatsPerBar: 4, layout })).toMatchObject({ bars: 2, step: 0.5, others: 0 })
    expect(changes.find(c => c.op === 'setTransport')).toMatchObject({ loopEnabled: true, loopStart: 0, loopEnd: endOf(project, blocks) })
    expect(changes.find(c => c.op === 'addTrack')?.channel?.gain ?? changes.find(c => c.op === 'setTrackChannel')?.gain, 'as loud as drums that are added').toBe(PARTS[0].gain)
  })

  it('uses drums the kit has: every column is a note the drum kit answers', () => {
    const notes = readFileSync(resolve(root, 'plugins/drumkit/src/params.rs'), 'utf8').match(/NOTES: \[u8; INSTRUMENTS\] = \[([^\]]+)\]/)[1].split(',').map(Number)
    for (const { pitches } of layout.columns) expect(notes).toContain(pitches[0])
  })
})
