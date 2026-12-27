// src/quality/Compare.js
//
// What changed in a song between two reports of the song check (SongCheck.js), so that nobody has to work it out from two lists of figures.
import { placeOf } from './Promises.js'

/** How far a figure moves before it counts as changed. Under this it is the rendering and not the song. */
const NOTICED = Object.freeze({ loudnessLufs: 0.5, rangeLu: 0.5, truePeakDbTP: 0.3, attacksPerBeat: 0.05, offBeatPercent: 3, coveredPercent: 5, heardBeforePercent: 3, barsPlayed: 1, differentBars: 1, seconds: 0.1 })

/** The names of a report's sections, those that share one told apart. */
const sectionNames = ({ sections }) => sections.map(({ name }, i) => {
  const nth = sections.slice(0, i).filter(s => s.name === name).length
  return nth === 0 ? name : `${name} (${nth + 1})`
})

/** The figures of a report that are compared, each under what it was measured of. */
function figures (report) {
  const found = new Map()
  const at = sectionNames(report)
  const add = (place, values) => { for (const [measure, value] of Object.entries(values)) if (measure in NOTICED && value !== undefined) found.set(JSON.stringify([place, measure]), value) }
  add({}, { ...report.loudness, loudnessLufs: report.loudness.integratedLufs, seconds: report.seconds, heardBeforePercent: report.repetition.heardBeforePercent })
  report.sections.forEach((values, i) => add({ section: at[i] }, values))
  for (const part of report.parts) {
    if (part.derived) { add({ part: part.name }, { loudnessLufs: part.loudnessLufs }); continue }
    add({ part: part.name }, { ...part, coveredPercent: part.masking?.coveredPercent })
    part.sections?.forEach((values, i) => add({ part: part.name, section: at[i] }, values))
  }
  return found
}

const without = (list, other) => list.filter(item => !other.includes(item))
/** A hint is the same one when it is about the same thing, whatever its figures now are. */
const about = ({ check, part, section, message }) => JSON.stringify(part || section ? [check, part, section] : [check, message.replace(/[\d.-]+/g, '#')])

/**
 * What is different in `now` from `before`. A place in only one of them is named under `added` or `removed` and its figures are not listed. `changes` has the largest first. `hintsGone` and `hintsNew` hold
 * the hints in words, and `unchanged` says outright that nothing moved.
 */
export function compareReports (before, now) {
  for (const key of ['loudness', 'repetition', 'sections', 'parts', 'hints']) if (!before?.[key]) throw new Error(`the earlier report has no ${key}, so it is not a whole report of the song check`)
  const taken = ({ loudness: { finished, sectionLevels } }) => (finished ? 'a finished mix' : sectionLevels ? 'the parts at the sections\' levels' : 'the parts added up')
  if (taken(before) !== taken(now)) throw new Error(`the earlier report measured ${taken(before)} and this one ${taken(now)}, so their loudness cannot be compared`)

  const [was, is] = [figures(before), figures(now)]
  const changes = []
  for (const [key, value] of is) {
    if (!was.has(key)) continue
    const [place, measure] = JSON.parse(key)
    const old = was.get(key)
    if (old === value || (old !== null && value !== null && Math.abs(value - old) < NOTICED[measure] - 1e-9)) continue
    changes.push({ size: old === null || value === null ? Infinity : Math.abs(value - old) / NOTICED[measure], change: { where: placeOf(place), measure, before: old, now: value } })
  }
  changes.sort((a, b) => (a.size === b.size ? 0 : b.size - a.size))
  const places = report => [...sectionNames(report).map(name => `section ${name}`), ...report.parts.map(({ name }) => `part ${name}`)]
  const only = (from, to) => from.filter(h => !to.some(t => about(t) === about(h))).map(h => h.message)
  const result = {
    added: without(places(now), places(before)), removed: without(places(before), places(now)), changes: changes.map(c => c.change),
    hintsGone: only(before.hints, now.hints), hintsNew: only(now.hints, before.hints)
  }
  return Object.values(result).every(list => list.length === 0) ? { unchanged: true } : result
}
