// src/host/Songs.js
//
// The songs made on the simple page, kept in this browser without anybody pressing Save. Each is a session as Save would write it (Turtle, or a zip
// with its audio), under an id of its own, since two songs may have one title. Nothing is lost by accident: a deleted song stays until it is
// removed for good, and a song changed in another tab meanwhile is not written over.
import { createKeptStore } from './KeptStore.js'

export function createSongs ({ newId = () => crypto.randomUUID(), ...options } = {}) {
  const store = createKeptStore({ database: 'jiggy-songs', store: 'songs', what: 'a song', ...options })
  const about = async id => (await store.list()).find(entry => entry.name === id)
  const described = ({ name, savedAt, title, parts, deleted }) => ({ id: name, savedAt, title, parts, deleted })

  return {
    /** Every song, the latest first, as `{ id, title, parts, savedAt, deleted }`. */
    async list () { return (await store.list()).map(described).sort((a, b) => b.savedAt - a.savedAt) },

    /**
     * Keep a song: `{ kind, bytes, title, parts }`, `parts` how many tracks it has. `over` is what `keep` gave for the copy this one replaces, or null for a
     * new song. Where that copy has been changed, deleted or removed since by somebody else, both are kept. Gives `{ id, savedAt }`.
     */
    async keep ({ kind, bytes, title, parts }, over = null) {
      if (!(bytes instanceof Uint8Array) || (kind !== 'turtle' && kind !== 'zip')) throw new Error('a song needs kind and bytes')
      const before = over && await about(over.id)
      const id = before && !before.deleted && before.savedAt === over.savedAt ? over.id : newId()
      await store.save(id, { kind, bytes }, { about: { title, parts, deleted: false } })
      return { id, savedAt: (await about(id)).savedAt }
    },

    /** The song as kept, `{ id, savedAt, title, kind, bytes }`, or null. */
    async get (id) {
      const [record, entry] = [await store.get(id), await about(id)]
      return record && entry ? { id, savedAt: entry.savedAt, title: entry.title, kind: record.kind, bytes: record.bytes } : null
    },

    /** Put a song among the deleted, or bring it back. Gives what `keep` gives, and `was`, when it was last kept before that. */
    async setDeleted (id, deleted) {
      const [record, entry] = [await store.get(id), await about(id)]
      if (!record || !entry) throw new Error('that song is no longer here')
      await store.save(id, { kind: record.kind, bytes: record.bytes }, { about: { title: entry.title, parts: entry.parts, deleted } })
      return { id, savedAt: (await about(id)).savedAt, was: entry.savedAt }
    },

    /** Take a song out for good. */
    remove (id) { return store.remove(id) }
  }
}
