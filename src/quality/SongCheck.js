// src/quality/SongCheck.js
//
// The musical checks of a whole song, from what each part and the mix sounded like (PartListener.js), their notes where they are known, and where the sections are: how loud
// it is, how much one section differs from the next, how busy the rhythm is, how much of each part the others cover, and how much comes round again.
//
// It gives figures, and hints where a figure passes a limit in LIMITS. A hint is a reason to listen. A drone, a round and a club track each pass one of them on purpose.
import { BARK_BANDS } from './Hearing.js'
import { checkSections, createLayout, SLOTS_PER_BEAT } from './Layout.js'
import { measureMasking } from './Masking.js'
import { differenceDb, likeness, longestLoop, numberBars } from './Repetition.js'

export const LIMITS = Object.freeze({
  /** A join between sections is flat where every one of these is under its limit and no part comes in or goes out. */
  flatLoudnessLu: 1,
  flatDensityRatio: 1.15,
  flatToneDb: 1.5,
  /** The busiest section against the calmest, over the whole song. */
  evenDensityRatio: 1.25,
  /** How much of a part may be covered in a section. */
  covered: 0.5,
  /** The whole arrangement, unchanged, this many times round and for this many bars. */
  loopTimes: 4,
  loopBars: 16,
  /** How like an earlier section one has to be for something to have come back, in a song of at least this many sections. */
  returns: 0.25,
  returnSections: 4,
  truePeakDbTP: -1
})

const round = (value, places = 1) => (value === null || !Number.isFinite(value) ? null : Math.round(value * 10 ** places) / 10 ** places)
const percent = share => Math.round(share * 100)
const lufs = energy => -0.691 + 10 * Math.log10(energy)
const mean = list => list.reduce((a, b) => a + b, 0) / list.length

/** Windows of `length` tenths of a second, a tenth apart, as mean energies. */
function windows (energies, length) {
  const found = []
  let sum = 0
  for (let i = 0; i < energies.length; i++) {
    sum += energies[i]
    if (i >= length) sum -= energies[i - length]
    if (i >= length - 1) found.push(Math.max(0, sum / length))
  }
  return found
}
const above = (list, level) => list.filter(e => e > 0 && lufs(e) >= level)

/** Integrated loudness to ITU-R BS.1770 of a stretch of tenth-second energies, or null where it is silent or shorter than 400 ms. */
export function integratedLoudness (energies) {
  const audible = above(windows(energies, 4), -70)
  if (audible.length === 0) return null
  return lufs(mean(above(audible, lufs(mean(audible)) - 10)))
}

/** Loudness range to EBU Tech 3342, in LU: how far the quiet passages are from the loud ones. Null under three seconds. */
export function loudnessRange (energies) {
  const audible = above(windows(energies, 30), -70)
  if (audible.length === 0) return null
  const levels = above(audible, lufs(mean(audible)) - 20).map(lufs).sort((a, b) => a - b)
  const at = share => levels[Math.round(share * (levels.length - 1))]
  return at(0.95) - at(0.1)
}

/** The notes of each bar as `slot:pitch`, and the slots of each in which something begins, from the notes or, where they are not known, from the sound. */
function placeNotes ({ notes, sound }, layout) {
  const known = Array.isArray(notes)
  if (!known && sound.attackSeconds === null) throw new Error('a part without notes is listened to for where its sounds begin')
  const perBar = known ? Array.from({ length: layout.count }, () => new Set()) : null
  const attacks = Array.from({ length: layout.count }, () => new Set())
  const beats = known ? notes.map(n => n.startBeat) : sound.attackSeconds.map(layout.beatAtSeconds).filter(beat => beat !== null)
  beats.forEach((beat, i) => {
    const place = layout.placeOfBeat(beat)
    if (!place) return
    attacks[place.bar].add(place.slot)
    if (known) perBar[place.bar].add(`${place.slot}:${notes[i].pitch}`)
  })
  return { perBar, attacks, from: known ? 'notes' : 'sound' }
}

/** Attacks in a beat, and the share of them that are not on one, over bars `from` to `to`. Several at once are one. */
function density (lists, layout, from, to) {
  let beats = 0
  let attacks = 0
  let off = 0
  for (let bar = from; bar < to; bar++) {
    beats += layout.beatsIn(bar)
    for (const slot of new Set(lists.flatMap(list => [...list[bar]]))) {
      attacks++
      if (slot % SLOTS_PER_BEAT !== 0) off++
    }
  }
  return { attacksPerBeat: attacks / beats, offBeat: attacks === 0 ? null : off / attacks }
}

const slice = (sound, layout, from, to) => sound.energies.slice(Math.round(layout.startOf(from) / sound.energySeconds), Math.round(layout.startOf(to) / sound.energySeconds))

/** What share of a section's power is in each band, so that two sections can be compared in tone whatever their levels. */
function tone (sound, layout, from, to) {
  const powers = new Float64Array(BARK_BANDS)
  const first = Math.ceil(layout.startOf(from) / sound.frameSeconds)
  const end = Math.min(sound.bands.length / BARK_BANDS, Math.ceil(layout.startOf(to) / sound.frameSeconds))
  for (let frame = first; frame < end; frame++) for (let b = 0; b < BARK_BANDS; b++) powers[b] += sound.bands[frame * BARK_BANDS + b]
  const all = powers.reduce((a, b) => a + b, 0)
  return all === 0 ? null : powers.map(p => p / all)
}

const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/**
 * `song` is
 * - `bars`, `endSeconds`: as createLayout takes them. `sections`: `[{ name, fromBar, bars }]`, in order, or none.
 * - `parts`: `[{ name, sound, notes, derived }]`. `sound` is what a PartListener made of the part as the mix has it, faded and filtered. `notes` is `[{ startBeat, pitch }]` from
 *   the start of the song, or null where they are not known. `derived` is a return, such as a reverb: it covers others and is not checked itself.
 * - `mix`: `{ sound, finished, sectionLevels }`. `finished` is false for parts only added up, whose peak and level say nothing about a file, and `sectionLevels` true where
 *   they were added up with a level for each section.
 */
export function checkSong ({ bars, endSeconds, sections: given, parts, mix }) {
  if (!parts?.length) throw new Error('a song has at least one part')
  const layout = createLayout({ bars, endSeconds })
  const sections = checkSections(given, layout)
  const sounds = [...parts.map(p => p.sound), mix.sound]
  if (sounds.some(s => s.sampleRate !== mix.sound.sampleRate)) throw new Error(`every part has the sample rate of the mix, ${mix.sound.sampleRate} Hz`)
  const names = parts.map(p => p.name)
  if (new Set(names).size !== names.length) throw new Error('each part has a name of its own')
  const own = parts.map((p, i) => i).filter(i => !parts[i].derived)
  const placed = new Map(own.map(i => [i, placeNotes(parts[i], layout)]))
  const rows = new Map(own.map(i => [i, numberBars(parts[i].sound, placed.get(i).perBar, layout)]))
  const masking = measureMasking(parts.map(p => p.sound), layout)
  const attacks = own.map(i => placed.get(i).attacks)
  const hints = []
  const hint = (check, message, where = {}) => hints.push({ check, ...where, message })

  // A last note that rings over the line into the first bar of a section, where the part starts nothing, belongs to the section before.
  const barsPlayedIn = (i, { from, to }) => {
    const row = rows.get(i).slice(from, to)
    const { attacks: starts, from: known } = placed.get(i)
    const ringsOver = known === 'notes' && from > 0 && to - from > 1 && row.findLastIndex(n => n !== 0) === 0 && starts.slice(from, to).every(bar => bar.size === 0)
    return ringsOver ? 0 : row.filter(n => n !== 0).length
  }
  const plays = (i, section) => barsPlayedIn(i, section) > 0
  const covered = (i, from, to) => {
    const found = masking.share(i, from, to)
    return found && { coveredPercent: percent(found.covered), by: found.by.filter(b => b.share >= 0.05).map(b => ({ part: names[b.part], percent: percent(b.share) })), bandsPercent: Object.fromEntries(Object.entries(found.bands).map(([band, share]) => [band, percent(share)])) }
  }

  // One part in one section, over all its bars, so that a part which plays in half of them is half as busy.
  const within = (i, { name, from, to }) => {
    const barsPlayed = barsPlayedIn(i, { from, to })
    if (barsPlayed === 0) return { section: name, barsPlayed, attacksPerBeat: 0 }
    const busy = density([placed.get(i).attacks], layout, from, to)
    return {
      section: name, barsPlayed, loudnessLufs: round(integratedLoudness(slice(parts[i].sound, layout, from, to))), attacksPerBeat: round(busy.attacksPerBeat, 2),
      offBeatPercent: busy.offBeat === null ? null : percent(busy.offBeat), coveredPercent: covered(i, from, to)?.coveredPercent ?? null
    }
  }

  // Loudness.
  const loudness = {
    integratedLufs: round(integratedLoudness(mix.sound.energies)), rangeLu: round(loudnessRange(mix.sound.energies)),
    truePeakDbTP: mix.finished && mix.sound.truePeak > 0 ? round(20 * Math.log10(mix.sound.truePeak)) : null, finished: mix.finished, sectionLevels: mix.sectionLevels === true
  }
  if (loudness.truePeakDbTP !== null && loudness.truePeakDbTP > LIMITS.truePeakDbTP) hint('loudness', `The true peak is ${loudness.truePeakDbTP} dBTP, over ${LIMITS.truePeakDbTP}, so a lossy file or a converter may clip.`)
  for (const [i, { sound: { nonFinite } }] of parts.entries()) if (nonFinite) hint('loudness', `${names[i]} has ${nonFinite} samples that are not numbers. They were measured as silence.`, { part: names[i] })

  // Each section, and how it differs from the one before.
  const told = sections.map((section, at) => {
    const { from, to } = section
    const busy = density(attacks, layout, from, to)
    const playing = own.filter(i => plays(i, section))
    const earlier = sections.slice(0, at).map(s => ({ section: s.name, share: likeness([...rows.values()], s, section) })).sort((a, b) => b.share - a.share)[0]
    return {
      section, playing, tone: tone(mix.sound, layout, from, to),
      out: {
        name: section.name, fromBar: from + 1, bars: to - from, loudnessLufs: round(integratedLoudness(slice(mix.sound, layout, from, to))),
        attacksPerBeat: round(busy.attacksPerBeat, 2), offBeatPercent: busy.offBeat === null ? null : percent(busy.offBeat), parts: playing.map(i => names[i]),
        likeEarlier: earlier && earlier.share > 0 ? { section: earlier.section, percent: percent(earlier.share) } : null
      }
    }
  })
  told.forEach((now, at) => {
    if (at === 0) return
    const was = told[at - 1]
    const comeIn = now.playing.filter(i => !was.playing.includes(i)).map(i => names[i])
    const goOut = was.playing.filter(i => !now.playing.includes(i)).map(i => names[i])
    const levels = [was.out.loudnessLufs, now.out.loudnessLufs]
    const lu = levels.includes(null) ? null : round(levels[1] - levels[0])
    const rates = [was.out.attacksPerBeat, now.out.attacksPerBeat]
    const ratio = Math.max(...rates) === 0 ? 1 : Math.max(...rates) / Math.min(...rates)
    const toneDb = was.tone && now.tone ? round(differenceDb(was.tone, now.tone)) : null
    now.out.change = { from: was.out.name, loudnessLu: lu, attacksPerBeat: round(rates[1] - rates[0], 2), toneDb, comeIn, goOut }
    if (comeIn.length === 0 && goOut.length === 0 && lu !== null && toneDb !== null && Math.abs(lu) < LIMITS.flatLoudnessLu && ratio < LIMITS.flatDensityRatio && toneDb < LIMITS.flatToneDb) {
      hint('contrast', `${now.out.name} is hardly different from ${was.out.name}: ${Math.abs(lu)} LU in loudness, ${toneDb} dB in tone, much the same rhythm, and no part comes in or goes out.`, { section: now.out.name })
    }
  })
  if (sections.length < 2) hint('contrast', 'There are not two sections to compare, so contrast was not measured.')
  const rates = told.map(t => t.out.attacksPerBeat).filter(rate => rate > 0)
  if (rates.length >= 3 && Math.max(...rates) / Math.min(...rates) < LIMITS.evenDensityRatio) {
    hint('density', `Every section is about as busy as the rest, from ${Math.min(...rates)} to ${Math.max(...rates)} attacks in a beat.`)
  }

  // Each part.
  const everyBar = { from: 0, to: layout.count }
  const spans = sections.length > 0 ? sections : [{ name: null, ...everyBar }]
  const partsOut = parts.map((part, i) => {
    const level = { name: part.name, loudnessLufs: round(integratedLoudness(part.sound.energies)) }
    if (part.derived) return { ...level, derived: true }
    const row = rows.get(i)
    const heard = row.filter(n => n !== 0).length
    if (heard === 0) { hint('loudness', `${part.name} is silent all through.`, { part: part.name }); return { ...level, barsPlayed: 0, attacksPerBeat: 0, sections: sections.map(section => within(i, section)) } }
    const playedBars = row.flatMap((n, bar) => (n === 0 ? [] : [bar]))
    const busy = playedBars.map(bar => density([placed.get(i).attacks], layout, bar, bar + 1).attacksPerBeat)
    const all = density([placed.get(i).attacks], layout, 0, layout.count)
    // Where it plays for a bar or two at most, what is covered is an entry or a tail.
    const worst = spans.filter(s => row.slice(s.from, s.to).filter(n => n !== 0).length >= Math.max(2, (s.to - s.from) / 4)).map(s => ({ section: s.name, ...covered(i, s.from, s.to) })).filter(s => s.coveredPercent >= LIMITS.covered * 100 && s.by.length > 0)
    if (worst.length > 0) {
      const most = worst.reduce((a, b) => (b.coveredPercent > a.coveredPercent ? b : a))
      const where = most.section === null ? '' : ` in ${list(worst.map(w => w.section))}`
      const bands = Object.entries(most.bandsPercent).filter(([, p]) => p >= LIMITS.covered * 100).map(([band]) => band)
      hint('masking', `${part.name} is largely covered${where}, by up to ${most.coveredPercent}%, mostly by ${list(most.by.slice(0, 2).map(b => b.part))}${bands.length ? ` (${list(bands)})` : ''}.`, { part: part.name, sections: worst.map(w => w.section).filter(name => name !== null) })
    }
    return {
      ...level, barsPlayed: heard, differentBars: new Set(row.filter(n => n !== 0)).size, longestLoop: longestLoop([row]),
      attacksPerBeat: round(mean(busy), 2), offBeatPercent: all.offBeat === null ? null : percent(all.offBeat), attacksFrom: placed.get(i).from,
      masking: covered(i, 0, layout.count), sections: sections.map(section => within(i, section))
    }
  })

  // What comes round.
  const all = [...rows.values()]
  const loop = all.length ? longestLoop(all) : null
  if (loop && loop.times >= LIMITS.loopTimes && loop.bars >= LIMITS.loopBars) {
    hint('repetition', `Nothing at all changes from bar ${loop.fromBar} for ${loop.bars} bars: ${loop.periodBars === 1 ? 'one bar' : `the same ${loop.periodBars} bars`} ${loop.times} times.`)
  }
  const played = all.flat().filter(n => n !== 0).length
  const fresh = all.reduce((sum, row) => sum + new Set(row.filter(n => n !== 0)).size, 0)
  const back = told.slice(1).map(t => t.out.likeEarlier?.percent ?? 0)
  if (sections.length >= LIMITS.returnSections && Math.max(...back) < LIMITS.returns * 100) {
    hint('repetition', `No section brings back an earlier one: the nearest is ${Math.max(...back)}% the same.`)
  }

  return {
    bars: layout.count, seconds: round(endSeconds), loudness,
    repetition: { longestLoop: loop, heardBeforePercent: played === 0 ? null : percent(1 - fresh / played) },
    sections: told.map(t => t.out), parts: partsOut, hints
  }
}
