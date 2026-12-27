// src/quality/Promises.js
//
// What a song set out to do, as figures: "hits in drift: attacksPerBeat at most 0.3". Each is tested against the report of the song check (SongCheck.js), so whoever wrote
// the song need not judge whether it did it.
/** What can be promised of each thing, and where the report has it. A figure keeps one name wherever it is measured. */
const MEASURES = Object.freeze({
  song: { loudnessLufs: r => r.loudness.integratedLufs, rangeLu: r => r.loudness.rangeLu, truePeakDbTP: r => r.loudness.truePeakDbTP, seconds: r => r.seconds, heardBeforePercent: r => r.repetition.heardBeforePercent },
  section: { loudnessLufs: s => s.loudnessLufs, attacksPerBeat: s => s.attacksPerBeat, offBeatPercent: s => s.offBeatPercent, partsPlaying: s => s.parts.length },
  part: { loudnessLufs: p => p.loudnessLufs, attacksPerBeat: p => p.attacksPerBeat, offBeatPercent: p => p.offBeatPercent, barsPlayed: p => p.barsPlayed, differentBars: p => p.differentBars, coveredPercent: p => p.masking?.coveredPercent },
  'part in a section': { loudnessLufs: p => p.loudnessLufs, attacksPerBeat: p => p.attacksPerBeat, offBeatPercent: p => p.offBeatPercent, barsPlayed: p => p.barsPlayed, coveredPercent: p => p.coveredPercent }
})

const kindOf = ({ part, section }) => (part !== undefined ? (section !== undefined ? 'part in a section' : 'part') : section !== undefined ? 'section' : 'song')
export const placeOf = ({ part, section }) => (part !== undefined ? (section !== undefined ? `${part} in ${section}` : part) : section ?? 'the song')
const tidy = value => Math.round(value * 100) / 100

/** The figure a promise is about, or why there is none. */
function find (report, { part, section, measure }) {
  let thing = report
  if (part !== undefined) {
    thing = report.parts.find(p => p.name === part)
    if (!thing) return { reason: `no part ${part} was checked` }
    if (thing.derived) return { reason: `${part} is a return, and returns are not checked themselves` }
  }
  if (section !== undefined) {
    const at = report.sections.findIndex(s => s.name === section)
    if (at < 0) return { reason: `there is no section ${section}` }
    if (report.sections.some((s, i) => i > at && s.name === section)) return { reason: `more than one section is called ${section}` }
    thing = part === undefined ? report.sections[at] : thing.sections[at]
  }
  const value = MEASURES[kindOf({ part, section })][measure](thing)
  if (value !== null && value !== undefined) return { value }
  if (measure === 'truePeakDbTP') return { reason: 'the peak is measured on a finished mix' }
  return { reason: part !== undefined && measure !== 'loudnessLufs' ? `${placeOf({ part, section })} plays nothing` : `${placeOf({ part, section })} is silent or too short` }
}

function read (promise, at) {
  const which = `promise ${at + 1}`
  const { part, section, than, measure, atLeast, atMost } = promise
  const other = Object.keys(promise).filter(key => !['part', 'section', 'than', 'measure', 'atLeast', 'atMost'].includes(key))
  if (other.length > 0) throw new Error(`${which} has ${other.join(', ')}, which is not known`)
  const kind = kindOf(promise)
  const measures = Object.keys(MEASURES[kind])
  if (!measures.includes(measure)) throw new Error(`${which} is about ${measure}, which is not measured for a ${kind}. It may be ${measures.join(', ')}`)
  if (than !== undefined && section === undefined) throw new Error(`${which} compares with ${than} but names no section of its own`)
  const limits = [atLeast, atMost].filter(limit => limit !== undefined)
  if (limits.length === 0) throw new Error(`${which} has neither atLeast nor atMost, so nothing would break it`)
  if (!limits.every(Number.isFinite)) throw new Error(`${which} has a limit that is not a number`)
  if (limits.length === 2 && atLeast > atMost) throw new Error(`${which} cannot be kept: at least ${atLeast} and at most ${atMost}`)
  const bounds = [atLeast !== undefined && `at least ${atLeast}`, atMost !== undefined && `at most ${atMost}`].filter(Boolean).join(' and ')
  return { ...promise, words: `${placeOf(promise)}: ${measure} ${bounds}${than === undefined ? '' : ` more than in ${than}`}` }
}

/** Throws where a promise could not be tested, which is worth knowing before a song is listened to. */
export function checkPromises (promises) {
  if (!Array.isArray(promises)) throw new Error('promises is a list')
  promises.forEach(read)
}

/**
 * `promises` is `[{ part, section, measure, atLeast, atMost, than }]`, with a part, a section, both, or neither for the whole song. With `than`, another section, the figure is
 * how much more it is than there. Each comes back as `kept`, `broken` or `not measured`. The last is not a pass: it says why nothing could be told.
 */
export function testPromises (promises, report) {
  return promises.map(read).map(promise => {
    const { words, than, atLeast = -Infinity, atMost = Infinity } = promise
    const here = find(report, promise)
    const there = than === undefined ? { value: 0 } : find(report, { ...promise, section: than })
    const reason = here.reason ?? there.reason
    if (reason) return { promise: words, status: 'not measured', reason }
    const value = tidy(here.value - there.value)
    return { promise: words, status: value >= atLeast && value <= atMost ? 'kept' : 'broken', measured: value }
  })
}
