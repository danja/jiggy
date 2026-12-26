// tests/web/SongShelf.test.js
//
// The shelf of songs over a stand-in session: when a song is kept, over what, and what happens where keeping or opening fails. The store is the real one.
import { describe, it, expect } from 'vitest'
import { parseHTML } from 'linkedom'
import { createSongShelf } from '../../web/app/Songs.js'
import { createSongs } from '../../src/host/Songs.js'
import { fakeIndexedDB } from '../host/fakeIndexedDB.js'

const text = bytes => new TextDecoder().decode(bytes)
function setup ({ navigator = {}, songSaveMs = 5, persisted = true } = {}) {
  const { document, Event } = parseHTML('<section id="songs" hidden><div id="songs-mount"></div><p id="songs-note" hidden></p></section><button id="song-open"></button><input id="song-file" type="file"><input id="song-name"><button id="send"></button>')
  let time = 0
  const songs = createSongs({ indexedDB: fakeIndexedDB(), now: () => ++time })
  // `notes` stands for the music.
  const project = { revision: 0, info: { title: null }, tracks: [{}, {}], notes: '', setInfo (patch) { Object.assign(project.info, patch) } }
  const change = notes => { project.notes = notes; project.revision++ }
  const load = (notes, title = null) => async () => { change(notes); project.info = { title }; return { ok: true, errors: [], loaded: new Set(), total: 0 } }
  const logs = []
  const downloads = []
  const opened = []
  const flags = { paused: false }
  const ctx = {
    document, $: id => document.getElementById(id), log: (m, kind = 'info') => logs.push([kind, m]), dispatcher: { project }, hostConfig: { songSaveMs },
    history: { finish: async () => {}, updateButtons () {} },
    sessions: {
      pack: async () => ({ kind: 'turtle', bytes: new TextEncoder().encode(JSON.stringify([project.notes, project.info.title])) }),
      openBytes: async bytes => { const [notes, title] = JSON.parse(text(bytes)); return load(notes, title)() }
    }
  }
  const shelf = createSongShelf(ctx, {
    store: songs, download: (bytes, name, type) => downloads.push([name, type, text(bytes)]), onOpened: r => opened.push(r), paused: () => flags.paused,
    navigator: { storage: { persist: async () => persisted, persisted: async () => persisted }, ...navigator }
  })
  shelf.mount()
  const press = async selector => { const el = typeof selector === 'string' ? document.querySelector(selector) : selector; el.dispatchEvent(new Event('click')); await new Promise(resolve => setTimeout(resolve, 60)) }
  const list = async () => (await songs.list()).map(s => [s.title, s.deleted])
  return { shelf, songs, project, change, load, logs, downloads, opened, flags, press, list, document, ctx, Event }
}

describe('the songs of the simple page', () => {
  it('has no song for a tune that was only heard, and one that keeps itself once it is changed', async () => {
    const { shelf, songs, change, load, list, document } = setup()
    await shelf.open(load('tune'), { called: 'Chiptune' })
    await shelf.keep()
    expect(await list()).toEqual([])
    change('mine')
    shelf.changed(); shelf.changed()
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(await list()).toEqual([['Chiptune', false]])
    change('mine too')
    await shelf.keep()
    const [only, ...rest] = await songs.list()
    expect(rest).toEqual([])
    expect(text((await songs.get(only.id)).bytes)).toBe('["mine too","Chiptune"]')
    expect(document.querySelector('.song-open').getAttribute('aria-current')).toBe('true')
    expect([document.getElementById('songs').hidden, document.getElementById('songs-note').hidden]).toEqual([false, true])
  })

  it('keeps the open song before it opens another, gives a second one a name of its own, and goes back to the first', async () => {
    const { shelf, change, load, list, project, press, document } = setup()
    await shelf.open(load('tune'), { called: 'Chiptune' })
    change('first')
    await shelf.open(load('tune'), { called: 'Chiptune' })
    expect(project.info.title).toBe('Chiptune 2')
    change('second')
    await press([...document.querySelectorAll('.song-open')].find(b => b.textContent === 'Chiptune'))
    expect([project.notes, project.info.title]).toEqual(['first', 'Chiptune'])
    expect(await list()).toEqual([['Chiptune 2', false], ['Chiptune', false]])
    change('first again')
    await shelf.keep()
    expect(await list()).toHaveLength(2)
  })

  it('keeps a file that was opened at once, under its own title or the name of the file', async () => {
    const { shelf, list } = setup()
    await shelf.openFile(new TextEncoder().encode('["a","From the desk"]'), 'session')
    await shelf.openFile(new TextEncoder().encode('["b",null]'), 'rain')
    expect(await list()).toEqual([['rain', false], ['From the desk', false]])
  })

  it('never writes what a failed opening left over the song that was open', async () => {
    const { shelf, songs, change, load, list, project } = setup()
    await shelf.open(load('tune'), { called: 'Tune' })
    change('good')
    await expect(shelf.open(async () => { change('half'); throw new Error('no network') }, { called: 'Next' })).rejects.toThrow('no network')
    change('half more')
    await shelf.keep()
    const kept = await Promise.all((await songs.list()).map(async s => JSON.parse(text((await songs.get(s.id)).bytes))[0]))
    expect(kept).toContain('good')
    expect(project.notes).toBe('half more')
    expect((await list()).length).toBe(2)
  })

  it('still has the song that was open after a file that is no song, and opens one at a time', async () => {
    const { shelf, change, load, list } = setup()
    await shelf.open(load('tune'), { called: 'Tune' })
    change('good')
    await expect(shelf.openFile(new TextEncoder().encode('a shopping list'), 'list')).rejects.toThrow()
    await expect(shelf.open(async () => undefined, { called: 'Next' })).rejects.toThrow('could not be opened')
    change('better')
    await shelf.keep()
    expect(await list()).toEqual([['Tune', false]])
    const [first, second] = await Promise.allSettled([shelf.open(load('one'), { called: 'One' }), shelf.open(load('two'), { called: 'Two' })])
    expect([first.status, second.reason.message]).toEqual(['fulfilled', 'another song is still opening'])
  })

  it('leaves the song open where it cannot be kept, and goes on when asked again', async () => {
    const { shelf, songs, change, load, project } = setup()
    await shelf.open(load('tune'), { called: 'Tune' })
    change('mine')
    songs.keep = async () => { throw new Error('the disk is full') }
    await expect(shelf.open(load('next'), { called: 'Next' })).rejects.toThrow(/could not be kept \(the disk is full\).*press again/)
    expect(project.notes).toBe('mine')
    await shelf.open(load('next'), { called: 'Next' })
    expect(project.notes).toBe('next')
  })

  it('is not kept in the middle of a recording, and says so when the browser may clear it', async () => {
    const { shelf, change, load, list, flags, document } = setup({ persisted: false })
    await shelf.open(load('tune'), { called: 'Tune' })
    change('a track for the microphone')
    flags.paused = true
    await shelf.keep()
    expect(await list()).toEqual([])
    flags.paused = false
    await shelf.keep()
    expect(await list()).toEqual([['Tune', false]])
    expect(document.getElementById('songs-note').hidden).toBe(false)
  })

  it('is deleted to where it can be brought back, and then removed', async () => {
    const { shelf, change, load, list, press, document } = setup()
    await shelf.open(load('tune'), { called: 'Tune' })
    change('mine')
    await shelf.keep()
    await press('[aria-label="Delete Tune"]')
    expect(await list()).toEqual([['Tune', true]])
    expect([document.querySelector('details').hidden, document.querySelector('summary').textContent]).toEqual([false, 'Deleted songs (1)'])
    await press('[aria-label="Bring back Tune"]')
    change('mine again')
    await shelf.keep()
    expect(await list()).toEqual([['Tune', false]])
    await press('[aria-label="Delete Tune"]')
    await press('[aria-label="Remove Tune for good"]')
    expect(await list()).toEqual([])
  })

  it('is called what is typed, and keeps its name where nothing is', async () => {
    const { shelf, change, load, list, document, Event } = setup()
    await shelf.open(load('tune'), { called: 'Tune' })
    change('mine')
    const name = document.getElementById('song-name')
    const type = async value => { name.value = value; name.dispatchEvent(new Event('change')); await new Promise(resolve => setTimeout(resolve, 60)) }
    await type('  Rain   on the bus ')
    expect((await list())[0][0].replace(/\s+/g, ' ').trim()).toBe('Rain on the bus')
    await type('  ')
    expect(name.value).toMatch(/^Rain/)
  })
})

describe('sending a song', () => {
  const named = (name, message = name) => Object.assign(new Error(message), { name })
  const send = async share => {
    const shared = []
    const s = setup({ navigator: share ? { canShare: ({ files }) => files.length === 1, share: async data => { shared.push(data); await share() } } : {} })
    await s.shelf.open(s.load('tune'), { called: 'Rain: on the bus' })
    await s.press('#send')
    return { ...s, shared, last: s.logs.at(-1) }
  }

  it('hands the phone a file named after the song', async () => {
    const { shared, downloads, last } = await send(async () => {})
    expect([shared[0].files[0].name, shared[0].files[0].type, downloads, last]).toEqual(['Rain-on-the-bus.ttl', 'text/turtle', [], ['info', 'Sent Rain-on-the-bus.ttl.']])
  })

  it.each([['the phone refuses that kind of file', async () => { throw named('NotAllowedError') }], ['the browser cannot share', null]])('puts it in the downloads where %s', async (_, share) => {
    const { downloads, last } = await send(share)
    expect(downloads).toEqual([['Rain-on-the-bus.ttl', 'text/turtle', '["tune","Rain: on the bus"]']])
    expect(last[1]).toMatch(/is in your downloads/)
  })

  it('does nothing more where the person changes their mind, and says what else went wrong', async () => {
    const stopped = await send(async () => { throw named('AbortError') })
    expect([stopped.downloads, stopped.last]).toEqual([[], ['info', 'Not sent.']])
    expect((await send(async () => { throw named('DataError', 'too big') })).last).toEqual(['error', 'too big'])
  })
})
