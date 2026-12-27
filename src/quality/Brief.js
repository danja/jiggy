// src/quality/Brief.js
//
// A report of the song check for a reader that can hold little, such as a small language model: what was promised, what changed and the hints first, then one line of figures
// for each section and part.
const MOST_CHANGES = 30

export function briefReport ({ bars, seconds, loudness, promises, comparison, hints, sections, parts }) {
  const changes = comparison?.changes ?? []
  return {
    ...(promises && { promises }),
    ...(comparison && { comparison: changes.length > MOST_CHANGES ? { ...comparison, changes: changes.slice(0, MOST_CHANGES), smallerChangesLeftOut: changes.length - MOST_CHANGES } : comparison }),
    hints, bars, seconds, loudness,
    sections: sections.map(({ name, bars, loudnessLufs, attacksPerBeat, offBeatPercent, parts }) => ({ name, bars, loudnessLufs, attacksPerBeat, offBeatPercent, parts })),
    parts: parts.map(({ name, derived, loudnessLufs, barsPlayed, attacksPerBeat, offBeatPercent, masking }) => ({
      name, loudnessLufs, ...(derived ? { derived } : { barsPlayed, attacksPerBeat, offBeatPercent, coveredPercent: masking?.coveredPercent ?? null })
    }))
  }
}
