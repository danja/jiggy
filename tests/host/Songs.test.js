// tests/host/Songs.test.js
import { describe, it, expect } from 'vitest'
import { createSongs } from '../../src/host/Songs.js'
import { fakeIndexedDB } from './fakeIndexedDB.js'

function shelf () {
  let time = 0
  let n = 0
  return createSongs({ indexedDB: fakeIndexedDB(), now: () => ++time, newId: () => `song-${++n}` })
}
const song = (title, byte = 1) => ({ kind: 'turtle', bytes: Uint8Array.of(byte), title, parts: 2 })

describe('the songs kept in the browser', () => {
  it('are listed latest first, two with one title too, and given back as they were', async () => {
    const songs = shelf()
    expect(await songs.list()).toEqual([])
    const first = await songs.keep(song('Rain', 7))
    await songs.keep(song('Rain', 8))
    expect((await songs.list()).map(s => [s.id, s.title, s.parts, s.deleted])).toEqual([['song-2', 'Rain', 2, false], ['song-1', 'Rain', 2, false]])
    expect(await songs.get(first.id)).toEqual({ ...first, title: 'Rain', kind: 'turtle', bytes: Uint8Array.of(7) })
    expect(await songs.get('none')).toBeNull()
  })

  it('replace the copy they came from, and only while nobody else has changed or deleted it', async () => {
    const songs = shelf()
    const seen = await songs.keep(song('Rain', 1))
    const later = await songs.keep(song('Rain', 2), seen)
    expect(later.id).toBe(seen.id)
    // Another tab still holds the first copy.
    const other = await songs.keep(song('Rain', 3), seen)
    expect(other.id).not.toBe(seen.id)
    expect((await songs.get(seen.id)).bytes).toEqual(Uint8Array.of(2))
    const deleted = await songs.setDeleted(other.id, true)
    expect(deleted.was).toBe(other.savedAt)
    expect((await songs.keep(song('Rain', 4), deleted)).id).not.toBe(other.id)
    expect(await songs.list()).toHaveLength(3)
  })

  it('come back from being deleted, until they are removed', async () => {
    const songs = shelf()
    const { id } = await songs.keep(song('Rain', 5))
    await songs.setDeleted(id, true)
    expect((await songs.list())[0]).toMatchObject({ title: 'Rain', parts: 2, deleted: true })
    await songs.setDeleted(id, false)
    expect((await songs.list())[0].deleted).toBe(false)
    expect((await songs.get(id)).bytes).toEqual(Uint8Array.of(5))
    await songs.remove(id)
    expect(await songs.list()).toEqual([])
    await expect(songs.setDeleted(id, true)).rejects.toThrow('that song is no longer here')
  })

  it('are refused without their bytes', async () => {
    await expect(shelf().keep({ ...song('x'), bytes: 'text' })).rejects.toThrow('a song needs kind and bytes')
  })
})
