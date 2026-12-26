// web/simple.js
//
// The simple page: start a new song or a tune, press Play, change the beat and the sounds while it plays.
//
// It is a second front end over the same model, dispatcher, engine, transport and
// panels as the studio page (docs/pwa.md), not a second implementation: the
// modules in web/app/ that it shares are given the same context they get there,
// with the parts that belong to the studio (the rack, the arrangement, the
// editors, undo) reduced to what the shared modules call and nothing more.
import { showAssetText } from '../src/ui/AssetText.js'
import { createMedia } from './app/Media.js'
import { createRuntime } from './app/Runtime.js'
import { createTransport } from './app/Transport.js'
import { createSessions } from './app/Sessions.js'
import { createPwa } from './app/Pwa.js'
import { createVoice } from './app/Voice.js'
import { createBounce, defaultDownload } from './app/Bounce.js'
import { createVisuals } from './app/Visuals.js'
import { createCarry } from './app/Carry.js'
import { createSongShelf } from './app/Songs.js'
import { createStrokes } from './app/Strokes.js'
import { createBeat } from './app/Beat.js'
import { createBlocks } from './app/Blocks.js'
import { createPartSounds } from './app/PartSounds.js'
import { createSongKey } from './app/SongKey.js'
import { createScript } from './app/Script.js'
import { createSkins } from './app/Skins.js'
import { microphoneAvailable } from '../src/host/Microphone.js'
import { createPanel } from '../src/ui/Panel.js'
import { createTrackCards, partPicture } from '../src/ui/TrackCards.js'
import { createSoundRack } from '../src/ui/SoundRack.js'
import { createTunePicker } from '../src/ui/TunePicker.js'
import { listPresets, fetchPreset } from '../src/ui/Presets.js'
import { inSignalOrder } from '../src/ops/OpenProject.js'
import { MASTER_TRACK } from '../src/model/ArrangementOps.js'

const $ = id => document.getElementById(id)

/** The last thing that happened, in a line under the title. Errors say so in words, not only by colour. */
const log = (message, kind = 'info') => {
  const status = $('status')
  status.textContent = kind === 'error' ? `Something went wrong: ${message}` : message
  status.classList.toggle('error', kind === 'error')
  console.log(`[jiggy simple] ${message}`)
}

const PRESS_SQUARES = 'Press the squares to change it.'

let redraw = () => {}

const ctx = {
  document,
  window,
  $,
  log,
  dispatcher: null,
  engine: null,
  analyser: null,
  metering: null,
  hostConfig: null,
  hostCapabilities: null,
  clipPlayer: null,
  // Only what the shared modules call. The studio's parts are not here.
  rack: { draw: () => redraw(), reset () {}, releaseKeys () {}, trackLabel: (track, index) => track.label ?? `Track ${index + 1}` },
  arrangement: { playhead: beat => { beats.playhead(beat); blocks.playhead(beat) }, reset () {}, razorArea: () => null, copiedSources: () => [] },
  editors: { parameter () {}, closeAll () {}, keepOnly () {}, beginOpening () {}, endOpening () {} },
  // No alignment setting on this page: the starting value in web/host.json applies.
  align: {
    preferred: fromConfig => fromConfig,
    sync () {},
    // What the opened session says, or the starting value when it says nothing, as the studio page does without its checkbox.
    fromSession () {
      const d = ctx.dispatcher
      d.setAlignTracks(d.project.settings.alignTracks ?? ctx.hostConfig.alignTracks)
    }
  },
  /** For the console and for a check driven from outside the page, as on the studio page. */
  expose () { window.__jigdaw = { dispatcher: ctx.dispatcher, engine: ctx.engine, bounce: ctx.bounce } }
}
ctx.media = createMedia(document)
ctx.skins = createSkins(ctx)
// A panel built while its skin was still loading is replaced when it arrives. The rack keeps the panels it has
// while the plugins are the same, so it is told these are stale.
ctx.skins.onReady(() => { rack.invalidate(); redraw() })
ctx.runtime = createRuntime(ctx)
ctx.transport = createTransport(ctx)
ctx.sessions = createSessions(ctx)
ctx.pwa = createPwa(ctx)
ctx.bounce = createBounce(ctx)
ctx.history = createStrokes(ctx)
let voice = null
ctx.songs = createSongShelf(ctx, { download: defaultDownload, onOpened: showSong, paused: () => voice?.recording() ?? false })
ctx.visuals = createVisuals(ctx, { download: defaultDownload })
ctx.visuals.mount()
ctx.script = createScript(ctx)
ctx.carry = createCarry(ctx, {
  self: 'simple', offerText: 'You have a piece open in the studio. Open it here?',
  open: bytes => ctx.songs.openFile(bytes, 'From the studio'), before: () => ctx.songs.keep()
})

// ── the instruments ───────────────────────────────────────────────────────────

const panels = new Map()

/**
 * The generated panel for one plugin, made once and kept, shown what the model says. Kept by the plugin behind
 * the node, not by the node's id alone: a new piece reuses ids (node-1 is a different plugin in each), and a
 * panel kept by id showed the last piece's controls on the new one's.
 */
function panelFor (nodeId) {
  const d = ctx.dispatcher
  const entry = d?.engineNode(nodeId)
  const profile = entry?.profile
  if (!profile) return null
  let panel = panels.get(nodeId)
  if (panel && panel.entry !== entry) { panels.delete(nodeId); panel = null }
  // A panel drawn before its skin arrived is drawn again with it. Asking also starts the fetch.
  const skinReady = ctx.skins.ready(profile)
  if (panel && panel.skinned !== skinReady) { panels.delete(nodeId); panel = null }
  if (!panel) {
    const skin = skinReady ? ctx.skins.prepare(profile, `panel-${nodeId}`) : null
    panel = createPanel(document, profile, (symbol, value) => {
      const applied = ctx.history.edit(`${nodeId} ${symbol}`, 'Change the sound', step => step.setParameter(nodeId, symbol, value))
      if (applied.ok) panel.update(symbol, applied.value)
    }, async (key, file) => {
      const result = d.loadAsset(nodeId, key, await file.arrayBuffer())
      if (!result.ok) log(`${key}: ${result.message}`, 'error')
      else showAssetText(panel, profile, d, nodeId)
      return result
    }, { scope: `panel-${nodeId}`, skin })
    panel.element.querySelector('h3')?.remove()
    panel.entry = entry
    panels.set(nodeId, panel)
    showAssetText(panel, profile, d, nodeId)
  }
  return panel.element
}

/** Push what the model holds into every panel that exists, so a change from anywhere shows. */
function syncPanels () {
  const d = ctx.dispatcher
  for (const [id, panel] of panels) {
    const node = d.project.node(id)
    const profile = d.engineNode(id)?.profile
    if (!node || !profile) continue
    for (const [symbol, value] of node.settings) panel.update(symbol, value)
    for (const port of profile.ports ?? []) if (!node.settings.has(port.symbol)) panel.update(port.symbol, port.defaultValue)
  }
}

const cards = createTrackCards(document, {
  // The master is a card of its own when something is on it, and its level and switch are the master's.
  onSwitch: (trackId, on) => {
    const result = ctx.history.edit(`switch ${trackId} ${on}`, on ? 'Turn on' : 'Turn off', d => trackId === MASTER_TRACK
      ? d.apply([{ op: 'setMaster', muted: !on }])
      : d.setTrackChannel(trackId, { muted: !on }))
    if (!result.ok) log(result.message, 'error')
  },
  onLevel: (trackId, gain) => {
    const result = ctx.history.edit(`loudness ${trackId}`, 'Change the loudness', d => trackId === MASTER_TRACK
      ? d.apply([{ op: 'setMaster', gain }])
      : d.setTrackChannel(trackId, { gain }))
    if (!result.ok) log(result.message, 'error')
  },
  onOpen: trackId => openScreen('rack', trackId),
  onBeat: trackId => openScreen('beat', trackId)
})
$('cards-mount').append(cards.element)

// ── the screens for one track ──────────────────────────────────────────────────

// "Change the sound" and "Change the beat" each take you to a screen of its own for that track, and the browser's Back
// returns to the instruments (a history entry per visit), as a person on a phone expects.
const rack = createSoundRack(document, { onBack: () => closeScreen({ fromBack: true }), onSound: name => partSounds.choose(screen.track, name), panelFor })
$('rack-mount').append(rack.element)
const blocks = createBlocks(ctx, {
  onChoose: () => redraw(),
  busy: () => (voice?.recording() ? 'you are recording. Press Stop recording first' : null)
})
const beats = createBeat(ctx, { blocks, onBack: () => closeScreen({ fromBack: true }) })
$('beat-mount').append(beats.element)

const partSounds = createPartSounds(ctx, { beats })
const songKey = createSongKey(ctx)

const SCREENS = {
  // `opener` begins the id of the button on a card that opens it.
  rack: { view: rack, hash: '#sound', opener: 'open', has: hasRack, show: track => { rack.drawSounds(partSounds.offers(track)); rack.show({ label: nameOf(track), plugins: pluginsOf(track) }) }, update: track => { rack.drawSounds(partSounds.offers(track)); rack.update(pluginsOf(track)) } },
  beat: { view: beats, hash: '#beat', opener: 'beat', has: track => beats.has(track), show: track => beats.show(track, `${nameOf(track)}${inBlock()}`), update: () => beats.update() }
}
// `{ kind, track }`, or null at the instruments.
let screen = null

function pluginsOf (trackId) {
  const d = ctx.dispatcher
  const { project } = d
  return inSignalOrder(project.nodes.filter(n => n.track === trackId), project.connections).map(node => {
    const profile = d.engineNode(node.id)?.profile
    return { id: node.id, label: node.label ?? profile?.label ?? node.id, about: about(profile) }
  })
}

/** What the master is called here: it is what everything sounds through together. */
const MASTER_LABEL = 'Everything together'

/** Whether a rack can be shown for this id: a track, or the master when something is on it. */
function hasRack (trackId) {
  const { project } = ctx.dispatcher
  return trackId === MASTER_TRACK ? project.nodes.some(n => n.track === MASTER_TRACK) : Boolean(project.track(trackId))
}

function nameOf (trackId) {
  const { project } = ctx.dispatcher
  const track = project.track(trackId)
  return track ? (track.label ?? `Track ${project.tracks.indexOf(track) + 1}`) : MASTER_LABEL
}

/** Which block it is about, in words, or nothing in a song without them. */
const inBlock = () => { const block = blocks.current(); return block ? ` in ${block.letter}` : '' }

/** What a card says of the notes of its track (src/ui/TrackCards.js). */
function beatOf (trackId) {
  const offered = beats.offers(trackId)
  return offered && (offered.part ? offered.part.words + inBlock() : 'studio')
}

/** Which picture a track has: that of the part it is, a microphone for a recording, or null. */
function pictureOf (trackId) {
  const part = beats.offers(trackId)?.part
  if (part) return part.name.toLowerCase()
  return ctx.dispatcher.project.clips.some(c => c.track === trackId && c.kind === 'audio') ? 'voice' : null
}

/** A button for each part the song does not have. Pressed, it is put in, playing, with its notes in front of the person. */
function drawParts () {
  const missing = beats.missing()
  $('parts').hidden = missing.length === 0
  const names = missing.map(p => p.name).join()
  if ($('parts-mount').dataset.names === names) return
  $('parts-mount').dataset.names = names
  $('parts-mount').replaceChildren(...missing.map(part => {
    const button = document.createElement('button')
    button.type = 'button'
    button.append(partPicture(document, part.name.toLowerCase()), part.name)
    button.setAttribute('aria-label', `Add ${part.name.toLowerCase()}`)
    button.addEventListener('click', () => addPart(part).catch(error => log(error.message, 'error')))
    return button
  }))
}

let adding = false
async function addPart (part) {
  // A second press while the instrument loads would add two.
  if (adding) return
  adding = true
  try {
    log(`Adding ${part.name.toLowerCase()}...`)
    openScreen('beat', await beats.add(part))
    if (!ctx.transport.playing()) await ctx.transport.play()
    log(PRESS_SQUARES)
  } finally { adding = false }
}

function openScreen (kind, track) {
  const { view, hash, has, show } = SCREENS[kind]
  if (!ctx.dispatcher || !has(track)) return
  if (kind === 'beat' && voice?.recording()) { log('you are recording. Press Stop recording first', 'error'); return }
  screen = { kind, track }
  show(track)
  $('instruments').hidden = true
  // The style sheet clears the page of what a screen has no use for.
  $('main').dataset.screen = kind
  history.pushState({ screen: kind }, '', hash)
  syncPanels()
  view.focus()
  if (kind === 'beat') blocks.hearChosen()
}

function leaveScreen () {
  if (screen.kind === 'beat') blocks.hearSong()
  // There are no squares where this goes.
  if ($('status').textContent === PRESS_SQUARES) $('status').textContent = ''
  SCREENS[screen.kind].view.hide()
  screen = null
  delete $('main').dataset.screen
  $('instruments').hidden = false
}

/** Back to the instruments. From the Back button this steps the history back, so the browser's Back does the same. */
function closeScreen ({ fromBack = false } = {}) {
  if (screen === null) return
  const { kind } = screen
  const opener = `${SCREENS[kind].opener}-${screen.track}`
  leaveScreen()
  if (fromBack && history.state?.screen === kind) history.back()
  $(opener)?.focus()
}

// ── the songs and the song ─────────────────────────────────────────────────────

// The page is either the songs and ways to start one, or one song. The browser's Back goes from a grid to the song and from the song to the songs.
function showView (song) {
  $('home').hidden = song
  $('now').hidden = !song
  $('script-panel').hidden = !song
}

/** To the songs. Stop is not there, so the music stops, and a voice being recorded is kept. */
async function goHome () {
  if (screen !== null) leaveScreen()
  showView(false)
  $('new-song').focus()
  if (voice?.recording()) await voice.stop()
  if (ctx.transport.playing()) ctx.transport.stop()
}
const leaveSong = () => goHome().catch(error => log(error.message, 'error'))
$('home-back').addEventListener('click', () => (history.state?.screen === 'song' ? history.back() : leaveSong()))
window.addEventListener('popstate', () => {
  const at = history.state?.screen ?? null
  if (screen !== null && at !== screen.kind) closeScreen()
  if (at === null && $('home').hidden) leaveSong()
  // Forward, to a song that is still open.
  else if (at !== null && $('now').hidden && ctx.dispatcher) showView(true)
})

/** A sentence to say what a plugin is, from its own description, kept short. */
const about = profile => {
  const text = (profile?.comment ?? '').trim().split(/(?<=[.!?])\s/)[0] ?? ''
  return text.length > 140 ? `${text.slice(0, 137)}...` : text || null
}

redraw = () => {
  const d = ctx.dispatcher
  if (!d) return
  const { project } = d
  const made = project.tracks
  blocks.draw()
  cards.draw([
    ...project.orderedTracks.map(track => ({
      id: track.id,
      label: track.label ?? `Track ${made.indexOf(track) + 1}`,
      on: !track.channel.muted,
      level: track.channel.gain,
      part: pictureOf(track.id),
      beat: beatOf(track.id)
    })),
    // Last, because the tracks are what it is the sum of. Left out when nothing is on it, as then it has no
    // sound of its own to change and the tracks' own loudness is all there is.
    ...(hasRack(MASTER_TRACK) ? [{ id: MASTER_TRACK, label: MASTER_LABEL, on: !project.master.muted, level: project.master.gain, part: null, beat: null }] : [])
  ])
  drawParts()
  songKey.draw()
  // The screen follows the piece: drawn again if it changed, and closed if what it shows has gone.
  if (screen !== null) {
    if (SCREENS[screen.kind].has(screen.track)) SCREENS[screen.kind].update(screen.track)
    else closeScreen()
  }
  syncPanels()
  showSpeed()
  ctx.songs.changed()
}

// ── speed ─────────────────────────────────────────────────────────────────────

function showSpeed () {
  const bpm = Number($('tempo').value)
  $('tempo-value').textContent = `${bpm} beats a minute`
  $('tempo').setAttribute('aria-valuetext', `${bpm} beats a minute`)
}
$('tempo').addEventListener('input', async () => {
  showSpeed()
  await ctx.runtime.ensureRunning()
  const result = ctx.history.edit('tempo', 'Change the speed', d => d.apply([{ op: 'setTransport', tempoPoints: [{ atBeat: 0, bpm: Number($('tempo').value) }] }]))
  if (!result.ok) log(result.message, 'error')
})

// ── tunes ─────────────────────────────────────────────────────────────────────

let tunes = []
let current = null
const picker = createTunePicker(document, { onPick: tune => openTune(tune).catch(error => log(error.message, 'error')) })
$('tunes-mount').append(picker.element)

/** A song of the person's own, beginning with a beat that is already going, and the beat in front of them to change. */
async function newSong () {
  const url = new URL('new-song.ttl', document.baseURI).href
  const text = await fetchPreset({ fetch: address => fetch(address), url })
  if (ctx.transport.playing()) ctx.transport.stop()
  await ctx.songs.open(() => ctx.sessions.openSession(text, url), { called: 'My song' })
  const drums = ctx.dispatcher.project.tracks.find(track => beats.has(track.id))
  // Not there when the drum kit could not be loaded, which has been said.
  if (!drums) return
  openScreen('beat', drums.id)
  await ctx.transport.play()
  log(PRESS_SQUARES)
}
$('new-song').addEventListener('click', () => newSong().catch(error => log(error.message, 'error')))

async function openTune (tune) {
  log(`Opening ${tune.label}...`)
  const text = await fetchPreset({ fetch: url => fetch(url), url: tune.url })
  await ctx.songs.open(() => ctx.sessions.openSession(text, tune.url), { called: tune.label })
  current = tune.url
  picker.draw(tunes, { current })
}

/** Show the song that is open now. `opened` is what opening it gave, or null when only its name is new. */
function showSong (opened) {
  const { title } = ctx.dispatcher.project.info
  $('playing').textContent = title
  if (opened === null) return
  // A new piece starts at the instruments: the screen was for a track of the old one, and its history entry becomes the song's.
  if (screen !== null) leaveScreen()
  if (history.state?.screen) history.replaceState({ screen: 'song' }, '', '#song')
  else history.pushState({ screen: 'song' }, '', '#song')
  current = null
  picker.draw(tunes, { current })
  const from = document.activeElement
  showView(true)
  // What was pressed is no longer on the page.
  if (from === document.body || !from.getClientRects().length) $('play').focus()
  window.scrollTo(0, 0)
  blocks.reset()
  panels.clear()
  redraw()
  // A song with a plugin missing opens, quietly silent in one place: say so rather than call it ready.
  if (opened.errors.length > 0) log(`${title} opened with ${opened.loaded.size} of ${opened.total} instruments. ${opened.errors.join(' ')}`, 'error')
  else log(`${title} is ready. Press Play.`)
}

listPresets({ fetch: url => fetch(url), index: new URL('presets/index.json', document.baseURI).href })
  .then(found => {
    // Chiptune first: the one to start with.
    tunes = [...found].sort((a, b) => (b.label === 'Chiptune') - (a.label === 'Chiptune'))
    picker.draw(tunes, { current })
  })
  .catch(error => log(`the tunes could not be listed: ${error.message}`, 'error'))

// ── play ──────────────────────────────────────────────────────────────────────

$('play').addEventListener('click', () => ctx.transport.play().catch(error => log(error.message, 'error')))
$('stop').addEventListener('click', () => ctx.transport.stop())
// The whole piece as a WAV, rendered in the page faster than it plays; the status line says how far it is.
$('export').addEventListener('click', () => ctx.bounce.chooseWavExport().catch(error => log(error.message, 'error')))

// ── voice ─────────────────────────────────────────────────────────────────────

// Left out of the page when the browser cannot ask for a microphone. A check from
// outside may set `window.__jigdawMicrophone` to a function returning a stream.
const getUserMedia = constraints => (window.__jigdawMicrophone ?? (c => navigator.mediaDevices.getUserMedia(c)))(constraints)
if (window.__jigdawMicrophone || microphoneAvailable(navigator.mediaDevices)) {
  voice = createVoice(ctx, {
    getUserMedia,
    onState: on => {
      $('voice').setAttribute('aria-pressed', String(on))
      $('voice').textContent = on ? 'Stop recording' : 'Record my voice'
    }
  })
  $('voice').hidden = false
  $('voice').addEventListener('click', () => {
    // From the chosen block when the music is stopped, and with nothing coming round until it ends.
    if (!voice.recording()) blocks.hearOnce()
    voice.toggle().catch(error => log(error.message, 'error')).finally(() => { if (!voice.recording()) blocks.hearSong() })
  })
}

// A link to the studio carries the piece with it, and the studio offers it.
for (const link of document.querySelectorAll('a[href="./?studio"]')) ctx.carry.carryOnClick(link)
ctx.history.mount()
ctx.songs.mount()
ctx.carry.offer()
ctx.pwa.mount()
showSpeed()
