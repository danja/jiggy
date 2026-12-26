// src/ui/SongList.js
//
// The songs kept in this browser: a button to open each, and one to delete it. The deleted ones wait in a part of their own that is folded away,
// each with a button to bring it back.

const parts = n => `${n} ${n === 1 ? 'instrument' : 'instruments'}`

/** `when(ms)` gives the words for a time. */
export function createSongList (document, { onOpen, onDelete, onBringBack, onRemove, when = ms => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) }) {
  const element = document.createElement('div')
  const songs = document.createElement('ul')
  songs.className = 'songs'
  const bin = document.createElement('details')
  const summary = document.createElement('summary')
  const deleted = document.createElement('ul')
  deleted.className = 'songs'
  bin.append(summary, deleted)
  element.append(songs, bin)

  const button = (words, name, onClick, className) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = className
    b.textContent = words
    b.setAttribute('aria-label', name)
    b.addEventListener('click', onClick)
    return b
  }
  const row = (song, ...content) => {
    const li = document.createElement('li')
    const about = document.createElement('span')
    about.className = 'note'
    about.textContent = `${parts(song.parts)}, ${when(song.savedAt)}`
    li.append(...content.slice(0, 1), about, ...content.slice(1))
    return li
  }

  return {
    element,
    /** `list` as `Songs.list()` gives it, and the id of the one that is open. */
    draw (list, { current = null } = {}) {
      const [here, gone] = [list.filter(s => !s.deleted), list.filter(s => s.deleted)]
      songs.replaceChildren(...here.map(song => {
        const open = button(song.title, `Open ${song.title}`, () => onOpen(song), 'song-open')
        if (song.id === current) open.setAttribute('aria-current', 'true')
        return row(song, open, button('Delete', `Delete ${song.title}`, () => onDelete(song), 'song-side'))
      }))
      deleted.replaceChildren(...gone.map(song => {
        const name = document.createElement('span')
        name.className = 'song-name'
        name.textContent = song.title
        return row(song, name, button('Bring back', `Bring back ${song.title}`, () => onBringBack(song), 'song-side'), button('Remove for good', `Remove ${song.title} for good`, () => onRemove(song), 'song-side'))
      }))
      summary.textContent = `Deleted songs (${gone.length})`
      bin.hidden = gone.length === 0
    },
    /** Where the focus goes when the row it was in has gone. */
    focus () { (bin.hidden ? songs.querySelector('button') : summary)?.focus() }
  }
}
