// bin/song-check.js
//
// The musical checks of a song (src/quality/SongCheck.js) from files: a WAV of each part, their notes, and where the bars and sections are. For programs that make songs outside
// the browser. Valis (`valis-song quality`) and reaper-mcp (`check_song`) both call it, so that a figure means the same in each. The file it reads is docs/song-check.md, "From files".
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { readMidiFile } from '../src/model/MidiRead.js'
import { briefReport } from '../src/quality/Brief.js'
import { compareReports } from '../src/quality/Compare.js'
import { PartListener } from '../src/quality/PartListener.js'
import { checkPromises, testPromises } from '../src/quality/Promises.js'
import { checkSong } from '../src/quality/SongCheck.js'
import { isMain } from './is-main.js'

/** Files listened to at a time. Each is held whole while it is. */
const AT_ONCE = 4
const USAGE = 'usage: node bin/song-check.js <song.json>\n\nPrints the checks as JSON. The file is described in docs/song-check.md, "From files".'

const known = (thing, keys, what) => {
  const other = Object.keys(thing).filter(key => !keys.includes(key))
  if (other.length > 0) throw new Error(`${what} has ${other.join(', ')}, which is not known. It may have ${keys.join(', ')}`)
}

/** Listen to one file, as it is in the mix. */
const listen = options => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./song-check-part.js', import.meta.url), { workerData: options })
  worker.once('message', resolve)
  worker.once('error', error => reject(new Error(`${options.file}: ${error.message}`)))
})

/** `work` on each of `list`, a few at a time, in order. */
async function each (list, work) {
  const done = []
  let next = 0
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < list.length) { const at = next++; done[at] = await work(list[at]) } }))
  return done
}

async function notesOf (part, path) {
  if (part.notes) return part.notes.map(([startBeat, pitch]) => ({ startBeat, pitch }))
  if (!part.midi) return null
  const midi = readMidiFile(new Uint8Array(await readFile(path(part.midi))))
  return midi.tracks.flatMap(t => t.notes).map(n => ({ startBeat: n.tick / midi.division, pitch: n.pitch }))
}

/** Refuse to write over an earlier report: it is there to be compared with. */
async function refuseExisting (file) {
  const there = await access(file).then(() => true, () => false)
  if (there) throw new Error(`there is already a report at ${file}. Save this one under another name`)
}

async function readReport (file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) { throw new Error(`the earlier report could not be read: ${error.message}`) }
}

/** The checks for a song described in `song`, whose files are read against `folder`. */
export async function checkSongFiles (song, folder) {
  known(song, ['bars', 'endSeconds', 'sections', 'parts', 'mix', 'promises', 'before', 'save', 'brief'], 'the song')
  if (!Array.isArray(song.parts) || song.parts.length === 0) throw new Error('the song has no parts')
  if (!Array.isArray(song.sections)) throw new Error('sections is a list, empty for a song without them')
  const path = file => resolve(folder, file)
  for (const part of song.parts) known(part, ['name', 'audio', 'midi', 'notes', 'gain', 'highpassHz', 'derived'], `part ${part.name}`)
  for (const section of song.sections) known(section, ['name', 'fromBar', 'bars', 'gainDb'], `section ${section.name}`)
  // What could be refused later is refused before the listening, which is the slow part.
  if (song.promises !== undefined) checkPromises(song.promises)
  const before = song.before === undefined ? null : await readReport(path(song.before))
  if (song.save !== undefined) await refuseExisting(path(song.save))
  const { endSeconds } = song

  const heard = await each(song.parts, async part => {
    const notes = await notesOf(part, path)
    const { sound, kept } = await listen({
      file: path(part.audio), endSeconds, gain: part.gain ?? [1, 1], highpassHz: part.highpassHz ?? 0, keep: !song.mix, attacks: !part.derived && notes === null
    })
    return { name: part.name, notes, derived: part.derived === true, sound, kept }
  })
  const [{ sound: { sampleRate } }] = heard
  for (const { name, sound } of heard) if (sound.sampleRate !== sampleRate) throw new Error(`${name} is at ${sound.sampleRate} Hz and ${heard[0].name} at ${sampleRate}`)

  const sections = song.sections.map(({ name, fromBar, bars }) => ({ name, fromBar, bars }))
  const parts = heard.map(({ kept, ...part }) => part)
  const sound = song.mix ? (await listen({ file: path(song.mix), endSeconds, gain: [1, 1], highpassHz: 0, truePeak: true })).sound : addUp(song, heard, sampleRate)
  const finished = Boolean(song.mix)
  const report = checkSong({ bars: song.bars, endSeconds, sections, parts, mix: { sound, finished, sectionLevels: !finished && song.sections.some(s => s.gainDb !== undefined) } })
  if (song.promises !== undefined) report.promises = testPromises(song.promises, report)
  const comparison = before && compareReports(before, report)
  if (song.save !== undefined) {
    await mkdir(dirname(path(song.save)), { recursive: true })
    await writeFile(path(song.save), `${JSON.stringify(report)}\n`, { flag: 'wx' })
  }
  const whole = comparison ? { ...report, comparison } : report
  return song.brief === true ? briefReport(whole) : whole
}

/** The parts added up at the level each section has. It is not the finished mix, which may be compressed and brought to a loudness. */
function addUp (song, heard, sampleRate) {
  const start = bar => Math.round((bar < song.bars.length ? song.bars[bar].seconds : song.endSeconds) * sampleRate)
  const sides = [0, 1].map(side => {
    const total = new Float32Array(Math.ceil(song.endSeconds * sampleRate))
    for (const { kept } of heard) for (let i = 0; i < kept[side].length; i++) if (Number.isFinite(kept[side][i])) total[i] += kept[side][i]
    for (const { fromBar, bars, gainDb = 0 } of song.sections) {
      const gain = 10 ** (gainDb / 20)
      for (let i = start(fromBar - 1), end = Math.min(total.length, start(fromBar - 1 + bars)); i < end; i++) total[i] *= gain
    }
    return total
  })
  const listener = new PartListener(sampleRate)
  listener.push(...sides)
  return listener.finish()
}

if (isMain(import.meta.url)) {
  const [file, ...more] = process.argv.slice(2)
  if (!file || more.length > 0 || file.startsWith('-')) {
    console.error(USAGE)
    process.exit(file === '-h' || file === '--help' ? 0 : 1)
  }
  try {
    console.log(JSON.stringify(await checkSongFiles(JSON.parse(await readFile(file, 'utf8')), dirname(resolve(file))), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
