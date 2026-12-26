// src/model/ProjectSettings.js
//
// What a session says about itself beside what it contains: whether tracks are lined up with one another for latency (docs/latency.md,
// "Between tracks"). Held beside the project and outside the state a revision covers, as the title and the scripts are, because it is no edit to it.
// The key of the music is not here: changing it can move notes, so it is an edit, `setKey`, that undo takes back with them.
// A setting is null for "this session does not say". For alignTracks the person's own preference then applies.
// Saved on the project node in session.ttl (jig:alignTracks), see docs/project-format.md.

export const EMPTY_SETTINGS = Object.freeze({ alignTracks: null })

/**
 * The settings after applying a patch. `alignTracks` is a boolean, or null for not stated. Anything else throws, and
 * nothing is partly applied.
 */
export function patchSettings (current, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('project settings are an object with alignTracks')
  const next = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in EMPTY_SETTINGS)) throw new Error(`unknown project setting: ${key}`)
    if (value !== null && typeof value !== 'boolean') throw new Error(`${key} is true or false, or null for not stated`)
    next[key] = value
  }
  return next
}
