// src/model/KeyChange.js
//
// Putting a song in another key, notes and all, for the simple page. What a part plays keeps its place on the part's grid (src/model/SongParts.js), so a C chord in
// C major is a G chord in G major and a C minor one in C minor. Everything else moves by as much as the root did. Drums have no key, and a recording stays as it was sung.
import { partOf } from './SongParts.js'
import { columnOf } from './StepPattern.js'

/** Within the notes there are, an octave at a time. */
const playable = pitch => (pitch > 127 ? playable(pitch - 12) : pitch < 0 ? playable(pitch + 12) : pitch)

/**
 * The changes for the key `to`. `tuned(trackId)` is whether the notes of a track are pitches; it is false for drums and for what is not known. A locked clip refuses
 * all of it, since a song in two keys is worse than one left alone.
 */
export function describeKeyChange (project, to, tuned) {
  const { key: from } = project
  if (from === null) throw new Error('this song does not say what key it is in')
  const clips = project.clips.filter(c => c.kind === 'midi' && c.notes.length > 0 && tuned(c.track))
  if (clips.some(c => c.locked)) throw new Error('something in this song is locked in the studio, so it stays in its key')
  const by = to.root - from.root
  return [
    { op: 'setKey', key: to },
    ...clips.map(clip => {
      const part = partOf(clip, { drums: false, label: project.track(clip.track).label, key: from, beatsPerBar: project.transport.beatsPerBar })
      const [was, now] = part ? [part.layout(from).columns, part.layout(to).columns] : [[], []]
      const pitchOf = note => {
        const column = columnOf(clip.notes, was, note)
        return column < 0 ? playable(note.pitch + by) : now[column].pitches[was[column].pitches.indexOf(note.pitch)]
      }
      return { op: 'setClipNotes', id: clip.id, notes: clip.notes.map(note => ({ ...note, pitch: pitchOf(note) })) }
    })
  ]
}
