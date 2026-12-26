// web/app/Songs.js
//
// The songs of the simple page (docs/phone-songs.md): the open one keeps itself as it is changed, the others are in a list, and one travels as the file Save
// would write. A tune that was only listened to is not a song of the person's, so a song is first kept when something in it is changed.
import { createSongs } from '../../src/host/Songs.js'
import { createSongList } from '../../src/ui/SongList.js'
import { cleanName } from '../../src/host/FileNames.js'

const TYPES = { turtle: ['ttl', 'text/turtle'], zip: ['zip', 'application/zip'] }

/**
 * `download(bytes, name, type)` puts a file in the downloads. `onOpened(result)` is told when a song is open, with what opening gave. `paused()` is true while
 * the song is not to be kept, being in the middle of something. Elements: `#songs` around the list, `#songs-mount`, `#songs-note`, `#song-file`,
 * `#song-open`, `#song-name`, `#send`.
 */
export function createSongShelf (ctx, { download, onOpened, paused = () => false, store = createSongs(), navigator = globalThis.navigator }) {
  const { document, $, log } = ctx
  // What `keep` gave for the open song, or null while it has not been kept.
  let kept = null
  let known = null
  // `busy` from the press until a song is open, and `opening` while the session is being replaced, when it must not be kept.
  let busy = false
  let opening = false
  let timer = null
  let working = Promise.resolve()
  let warned = false

  const title = () => ctx.dispatcher.project.info.title
  const state = () => JSON.stringify([ctx.dispatcher.project.revision, title()])
  const settle = () => { known = state() }

  const list = createSongList(document, {
    onOpen: song => run(() => openSong(song.id)),
    onDelete: song => run(async () => {
      await setDeleted(song, true)
      await draw()
      list.focus()
      log(`Deleted ${song.title}. It is under Deleted songs, where you can bring it back.`)
    }),
    onBringBack: song => run(async () => { await setDeleted(song, false); await draw(); list.focus(); log(`${song.title} is back.`) }),
    onRemove: song => run(async () => { await store.remove(song.id); await draw(); list.focus(); log(`${song.title} is gone.`) })
  })
  /** The open song stays the open one when it is deleted and brought back, unless another tab has changed it. */
  async function setDeleted (song, deleted) {
    const { id, savedAt, was } = await store.setDeleted(song.id, deleted)
    if (kept?.id === id && kept.savedAt === was) kept = { id, savedAt }
  }
  const run = work => work().catch(error => log(error.message, 'error'))

  async function draw () {
    const songs = await store.list()
    list.draw(songs, { current: kept?.id ?? null })
    $('songs').hidden = songs.length === 0
    return songs
  }

  async function save () {
    const d = ctx.dispatcher
    if (opening || paused() || !d || known === null || known === state()) return
    // Noted first: a change made while the song is being written may not be in it, and is kept next time.
    const now = state()
    const packed = await ctx.sessions.pack({ recorded: false })
    const first = kept === null
    kept = await store.keep({ kind: packed.kind, bytes: packed.bytes, title: title(), parts: d.project.tracks.length }, kept)
    known = now
    warned = false
    // Asked once there is something to lose. A browser may say no without a word, and then the page says it.
    // Not waited for: a browser may put the question to the person, and the next change is kept meanwhile.
    if (first) navigator.storage.persist().then(yes => { $('songs-note').hidden = yes }).catch(error => log(error.message, 'error'))
    await draw()
  }

  /** Keep the open song now if it has changed. One at a time, so that a slow one is never overtaken. */
  function keep () {
    clearTimeout(timer)
    const next = working.then(save)
    working = next.catch(() => {})
    return next
  }

  /** The song may have changed: keep it once it has rested. */
  function changed () {
    clearTimeout(timer)
    timer = setTimeout(() => keep().catch(error => log(`your song could not be kept: ${error.message}. Press Send my song to have it as a file.`, 'error')), ctx.hostConfig.songSaveMs)
  }

  const free = (wanted, songs) => {
    const taken = new Set(songs.filter(s => !s.deleted).map(s => s.title))
    let name = wanted
    for (let n = 2; taken.has(name); n++) name = `${wanted} ${n}`
    return name
  }

  /**
   * Open something in place of the open song, which is kept first. `load` opens it, giving what `openSession` does. `called` is the title of one that has none,
   * and `as` the record it was kept in, or null for one that is new here. A new one is given a title of its own, and is kept at once where `mine`.
   */
  async function open (load, options) {
    if (busy) throw new Error('another song is still opening')
    busy = true
    try { return await replace(load, options) } finally { busy = false }
  }

  async function replace (load, { called, as = null, mine = false }) {
    await ctx.history.finish()
    try { await keep() } catch (error) {
      if (!warned) {
        warned = true
        throw new Error(`the song you have open could not be kept (${error.message}), so it was left open. Send it to have it as a file, or press again to go on without it`)
      }
    }
    opening = true
    const before = ctx.dispatcher && state()
    // A file that is no song is refused before anything is touched, and then the open song is still the one that was kept.
    const touched = () => !ctx.dispatcher || state() !== before
    let result
    try {
      result = await load()
      if (!result?.ok) throw new Error('that could not be opened')
      kept = as
      if (as === null) ctx.dispatcher.project.setInfo({ title: free(title() ?? called, await store.list()) })
      settle()
      if (mine) known = ''
    } catch (error) {
      // Whatever is there now is not the song that was, so it must never be written over it.
      if (touched()) {
        kept = null
        if (ctx.dispatcher) settle()
      }
      throw error
    } finally { opening = false }
    $('song-name').value = title()
    if (mine) await keep()
    await draw()
    ctx.history.updateButtons()
    onOpened(result)
    return result
  }

  async function openSong (id) {
    // Asked for after the open one is kept, since it may be the same.
    await ctx.history.finish()
    await keep().catch(() => {})
    const song = await store.get(id)
    if (!song) { await draw(); throw new Error('that song is no longer here') }
    return open(() => ctx.sessions.openBytes(song.bytes), { called: song.title, as: { id, savedAt: song.savedAt } })
  }

  /** Open a file from somewhere else, which is then a song here. */
  const openFile = (bytes, called) => open(() => ctx.sessions.openBytes(bytes), { called, mine: true })

  /** The song as a file, through the phone's own way of sending things where it takes such a file, and otherwise in the downloads. */
  async function send () {
    await ctx.history.finish()
    const { kind, bytes } = await ctx.sessions.pack({ recorded: false })
    const [ending, type] = TYPES[kind]
    const name = `${cleanName(title()) || 'song'}.${ending}`
    const files = [new File([bytes], name, { type })]
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: title() })
        log(`Sent ${name}.`)
        return
      } catch (error) {
        if (error.name === 'AbortError') { log('Not sent.'); return }
        // Chrome says it can share any file, and then refuses a kind it does not know.
        if (error.name !== 'NotAllowedError') throw error
      }
    }
    download(bytes, name, type)
    log(`${name} is in your downloads. Send it to your computer and open it in the full studio.`)
  }

  function mount () {
    $('songs-mount').append(list.element)
    $('song-open').addEventListener('click', () => $('song-file').click())
    $('song-file').addEventListener('change', event => run(async () => {
      const file = event.target.files[0]
      if (!file) return
      const bytes = new Uint8Array(await file.arrayBuffer())
      // Cleared so that choosing the same file again is a change too.
      event.target.value = ''
      await openFile(bytes, file.name.replace(/\.[^.]*$/, ''))
    }))
    $('song-name').addEventListener('change', () => run(async () => {
      const wanted = $('song-name').value.trim()
      if (wanted !== '') { ctx.dispatcher.project.setInfo({ title: wanted }); await keep(); onOpened(null) }
      $('song-name').value = title()
    }))
    $('send').addEventListener('click', () => run(send))
    // The last moment a phone gives a page before it may be closed.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') run(keep) })
    return run(draw)
  }

  return { open, openFile, keep, changed, mount }
}
