// bin/check-songs.js
//
// A song's whole journey, in a real Chrome (docs/phone-songs.md). On the simple page at phone width: a new song starts playing with its beat on the screen, is
// not kept until something is changed, and then keeps itself, a dragged slider is one step to undo, and the song is there after the page is closed. A voice is recorded and the song is sent. The
// studio opens the file, changes its speed and saves it, and the simple page opens that, with every note and sound the same as when it left.
//
//   npm run check:songs   exit 0 all of that holds, 1 it does not, 3 Chrome is not available
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { withChrome, waitFor, sleep } from './chrome-session.js'

const folder = await mkdtemp(join(tmpdir(), 'jig-songs-'))
// A tone in place of the microphone.
const MICROPHONE = `window.__jigdawMicrophone = async () => { const c = new AudioContext(), o = c.createOscillator(), d = c.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }`

try {
  const result = await withChrome(async ({ base, send, session, evaluate }) => {
    const lines = []
    const levels = []
    const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`)
    const click = async selector => {
      assert.ok(await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e || e.disabled || !e.getClientRects().length) return false; e.click(); return true })()`, { gesture: true }), `${selector} could be pressed`)
    }
    const status = (what, wanted, ms = 60000) => waitFor(what, async () => wanted.test(await text('#status')), ms)
    const songs = () => evaluate('[...document.querySelectorAll("#songs-mount .song-open")].map(b => b.textContent)')
    const project = part => evaluate(`JSON.stringify(window.__jigdaw.dispatcher.project.${part})`).then(JSON.parse)
    const level = async () => (await project('tracks'))[0].channel.gain
    const music = async () => ({ clips: (await project('clips')).sort((a, b) => (a.id < b.id ? -1 : 1)), nodes: await project('nodes'), connections: await project('connections'), levels: (await project('tracks')).map(t => t.channel.gain) })
    const choose = async (selector, file) => {
      const { root } = await send('DOM.getDocument', {}, session)
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector }, session)
      await send('DOM.setFileInputFiles', { files: [file], nodeId }, session)
    }
    const downloaded = async before => join(folder, await waitFor('the file', async () => (await readdir(folder)).find(f => !before.includes(f) && !f.endsWith('.crdownload'))))
    const phone = async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: true }, session)
      await send('Page.navigate', { url: `${base}/simple.html` }, session)
      await waitFor('the tunes', () => evaluate('document.querySelectorAll(".tunes button").length > 0'))
    }
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: MICROPHONE }, session)
    await send('Page.bringToFront', {}, session)

    await phone()
    await click('#new-song')
    await status('the new song', /^Press the squares/)
    await waitFor('the beat to be heard', () => evaluate('document.querySelectorAll("#meter .on, #meter .hot").length > 1'), 15000)
    await waitFor('the step that sounds to be lit', () => evaluate('!!document.querySelector(".steps tr.now")'), 5000)
    assert.equal(await evaluate('document.querySelectorAll("#meter .hot").length'), 0, 'it is not too loud')
    const sizes = await evaluate(`(() => { const all = [...document.querySelectorAll('.steps button')].map(b => b.getBoundingClientRect()); return { count: all.length, narrow: Math.min(...all.map(r => r.width)), low: Math.min(...all.map(r => r.height)), bottom: Math.max(...all.map(r => r.bottom)), tall: innerHeight, scroll: document.documentElement.scrollWidth, wide: innerWidth } })()`)
    assert.ok(sizes.count === 40 && sizes.narrow >= 44 && sizes.low >= 44, `each square is a finger wide: ${JSON.stringify(sizes)}`)
    assert.ok(sizes.bottom <= sizes.tall && sizes.scroll <= sizes.wide, `the bar fits on the screen: ${JSON.stringify(sizes)}`)
    assert.ok(await evaluate('(() => { const { top, bottom } = document.querySelector("#play").getBoundingClientRect(); return top >= 0 && bottom <= innerHeight })()'), 'Play is on the screen')
    await sleep(2500)
    assert.deepEqual([await songs(), await evaluate('document.querySelector("#undo").disabled')], [[], true], 'a song nobody has touched is not kept, and there is nothing to undo')

    const beat = async () => (await project('clips'))[0].notes.length
    const began = await beat()
    const square = name => `.steps button[aria-label="${name}"]`
    await click(square('Clap, beat 2'))
    assert.equal(await beat(), began + 1)
    assert.equal(await evaluate(`document.querySelector('${square('Clap, beat 2')}').getAttribute('aria-pressed')`), 'true')
    await click('#undo')
    await waitFor('the clap to go', async () => (await beat()) === began)
    // The keyboard: into the grid, two squares on, and Space presses the one that has the focus and keeps it.
    await evaluate(`document.querySelector('${square('Kick, beat 1')}').focus()`)
    for (const [key, code] of [['ArrowRight', 39], ['ArrowDown', 40], [' ', 32]]) {
      const event = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, ...(key === ' ' ? { text: ' ' } : {}) }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event }, session)
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event }, session)
    }
    assert.equal(await evaluate('`${document.activeElement.getAttribute("aria-label")} ${document.activeElement.getAttribute("aria-pressed")}`'), 'Snare, beat 1 and a half true')
    await click('#undo')
    await waitFor('the snare to go', async () => (await beat()) === began)
    await click('.beat-bars button:nth-child(2)')
    await click(square('Tom, beat 4 and a half'))
    await click(square('Kick, beat 1'))
    assert.deepEqual((await project('clips'))[0].notes.filter(n => n.pitch === 45 || (n.pitch === 36 && n.startBeat === 4)), [{ startBeat: 7.5, lengthBeats: 0.25, pitch: 45, velocity: 100 }], 'a tom in the second bar, and its first kick out')
    // Another beat altogether, and back.
    const mine = JSON.stringify((await project('clips'))[0].notes)
    await click('#beat-surprise')
    assert.notEqual(JSON.stringify((await project('clips'))[0].notes), mine, 'a surprise is another beat')
    assert.equal(await evaluate('document.querySelectorAll(".beat .note:not([hidden])").length'), 0, 'which the grid shows whole')
    await click('#undo')
    await waitFor('the beat to be back', async () => JSON.stringify((await project('clips'))[0].notes) === mine)
    await click('#beat-back')

    // The other parts, each put in while the music plays, heard by itself and known again by its grid.
    for (const [part, column, notes] of [['Bass', 'D', 1], ['Chords', 'Am', 3], ['Tune', 'C', 1]]) {
      await click(`[aria-label="Add ${part.toLowerCase()}"]`)
      await waitFor(part, async () => (await text('#beat-title')) === `${part} in A` && await evaluate('!document.querySelector("#beat").hidden'), 20000)
      const clip = async () => (await project('clips')).at(-1)
      const had = await clip()
      assert.deepEqual((await project('clips')).filter(c => c.track === had.track).map(c => [c.startBeat, c.lengthBeats]), [[0, 8], [8, 8], [16, 8], [24, 8]], 'in every block, as the drums are')
      await click(square(`${column}, beat 4`))
      const added = (await clip()).notes.filter(n => n.startBeat === 3 && !had.notes.some(h => h.startBeat === 3 && h.pitch === n.pitch))
      assert.equal(added.length, notes, `${part}: a press puts in ${notes}`)
      await waitFor('the step that sounds', () => evaluate('!!document.querySelector(".steps tr.now")'), 6000)
      const track = (await project('tracks')).at(-1).id
      const loudest = await evaluate(`(async () => {
        const { dispatcher: d, engine } = window.__jigdaw, others = d.project.tracks.filter(t => t.id !== ${JSON.stringify(track)})
        const mute = muted => d.withoutRecording(q => q.apply(others.map(t => ({ op: 'setTrackChannel', track: t.id, muted }))))
        await mute(true); await new Promise(r => setTimeout(r, 1500))
        let most = 0
        for (let i = 0; i < 25; i++) { most = Math.max(most, document.querySelectorAll('#meter .on, #meter .hot').length); await new Promise(r => setTimeout(r, 100)) }
        await mute(false)
        return most
      })()`)
      assert.ok(loudest > 2, `${part} is heard by itself: ${loudest} bars`)
      levels.push(`${part} ${loudest}`)
      await click('#beat-back')
    }
    assert.equal(await evaluate('document.querySelector("#parts").hidden'), true, 'nothing left to add')
    await sleep(5000)
    // It stays lit once anything has clipped, so it speaks for the whole time.
    assert.equal(await evaluate('document.querySelector("#clip").hidden'), true, 'all of it together does not clip')
    lines.push(`Bass, chords and a tune were added and each heard (bars of the meter: ${levels.join(', ')}), and all of it together does not clip`)
    // One undo takes a press back and one more the part.
    await click('#undo')
    await waitFor('the press to go', async () => (await project('tracks')).length === 4)
    await click('#undo')
    await waitFor('the tune to go', async () => (await project('tracks')).length === 3)
    assert.equal(await evaluate('document.querySelector("#parts-mount").textContent'), 'Tune')
    await click('#redo')
    await waitFor('the tune to be back', async () => (await project('tracks')).length === 4, 20000)
    await waitFor('redo again', () => evaluate('!document.querySelector("#redo").disabled'))
    await click('#redo')
    await sleep(500)
    await click('#main .card [id^=beat-]')
    await click('#beat-back')
    assert.match(await evaluate('document.activeElement.id'), /^beat-/, 'back at the button that opened it')

    // Blocks, all by buttons and while it plays: a copy to change, a square pressed in it alone, moved, and one too many taken out.
    const row = () => evaluate('[...document.querySelectorAll(".blocks li button")].map(b => b.textContent).join("")')
    const drums = async () => (await project('clips')).filter(c => c.track === 'track-1').sort((a, b) => a.startBeat - b.startBeat).map(c => c.notes.length - began)
    const heard = () => evaluate('(() => { const [bar, beat] = document.querySelector("#position").textContent.split(" . ").map(Number); return (bar - 1) * 4 + beat - 1 })()')
    assert.equal(await row(), 'AAAA')
    const same = await drums()
    assert.equal(new Set(same).size, 1, `a press was made in every A: ${same}`)
    await click('#block-at-2')
    await click('#block-copy')
    await waitFor('a B', async () => (await row()) === 'AABAA')
    assert.equal(await evaluate('document.querySelector("#block-at-3").getAttribute("aria-pressed")'), 'true', 'and the copy is chosen')
    await click('#main .card [id^=beat-]')
    assert.match(await text('#beat-title'), /in B$/)
    await click(square('Clap, beat 2'))
    assert.deepEqual((await drums()).map(n => n - same[0]), [0, 0, 1, 0, 0], 'only B has the clap')
    // The readout is written ten times a second.
    await sleep(250)
    const places = []
    for (let i = 0; i < 60; i++) { places.push(await heard()); await sleep(100) }
    assert.ok(places.every(b => b >= 16 && b < 24) && Math.max(...places) === 23 && Math.min(...places) === 16, `only B comes round while its beat is open: ${places.join(" ")}`)
    await click('#beat-back')
    await click('#block-right')
    await waitFor('B to move', async () => (await row()) === 'AAABA')
    await click('#block-at-5')
    await sleep(300)
    const jumped = await heard()
    assert.ok(jumped >= 32 && jumped < 36, `choosing a block goes to it: ${jumped}`)
    await waitFor('the block that plays to be marked', () => evaluate('document.querySelector(".blocks .now")?.id === "block-at-5"'))
    await click('#block-remove')
    await waitFor('the last A to go', async () => (await row()) === 'AAAB')
    await click('#block-again')
    await waitFor('B again', async () => (await row()) === 'AAABB')
    await click('#undo')
    await waitFor('the second B to go', async () => (await row()) === 'AAAB')
    assert.equal((await project('transport')).loopEnd, 32, 'the song comes round at its new end')
    const buttons = await evaluate(`(() => { const all = [...document.querySelectorAll('.blocks button')].filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect()); return { narrow: Math.min(...all.map(r => r.width)), low: Math.min(...all.map(r => r.height)), scroll: document.documentElement.scrollWidth, wide: innerWidth } })()`)
    assert.ok(buttons.narrow >= 56 && buttons.low >= 56 && buttons.scroll <= buttons.wide, `every button is easy to press: ${JSON.stringify(buttons)}`)
    lines.push('A block was copied, changed by itself, moved, taken out and put back by undo while it played, and only it came round while its beat was open')
    // Another sound and another key, each heard as it is pressed and each one step back.
    const settings = async () => JSON.stringify(await evaluate(`JSON.stringify([...window.__jigdaw.dispatcher.project.nodes[1].settings])`))
    const sung = async () => JSON.stringify([await project('key'), (await project('clips')).map(c => [c.id, ...c.notes.map(n => n.pitch)]).sort()])
    const [sound, tuning] = [await settings(), await sung()]
    await click('#main .card:nth-child(2) [id^=open-]')
    await waitFor('the first sound to be marked', () => evaluate('document.querySelector("#rack-sounds [aria-pressed=true]")?.textContent === "Warm"'))
    await click('#rack-sounds button:nth-child(5)')
    await waitFor('the other sound to be marked', () => evaluate('document.querySelector("#rack-sounds [aria-pressed=true]")?.textContent === "Robot"'))
    assert.notEqual(await settings(), sound)
    await click('#undo')
    await waitFor('the sound to be back', async () => (await settings()) === sound)
    await click('#rack-back')
    assert.doesNotMatch(await text('#status'), /squares/, 'where there are none')
    await click('#key-minor')
    await evaluate('(() => { const s = document.querySelector("#key-root"); s.value = "9"; s.dispatchEvent(new Event("change", { bubbles: true })) })()', { gesture: true })
    assert.deepEqual(await project('key'), { root: 9, scale: 'minor' })
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".card [id^=beat-]")].filter(b => !b.hidden).length'), 4, 'every part still has its grid')
    await sleep(4000)
    assert.equal(await evaluate('document.querySelector("#clip").hidden'), true, 'and it does not clip')
    await click('#undo')
    await waitFor('the note to be back', async () => (await project('key')).root === 0)
    await click('#undo')
    await waitFor('the key and its notes to be back', async () => (await sung()) === tuning)
    lines.push('A part was given another sound and the song another key, with its notes, and undo took back each')
    await click('#block-at-1')
    await click('#stop')
    await sleep(1000)

    // A slider moved as a finger moves it: an input event for each place it passes.
    const title = await evaluate('document.querySelector("#song-name").value')
    const before = await level()
    await evaluate(`(() => { const s = document.querySelector('.card .loud input'); for (const v of [0.9, 0.8, 0.7, 0.6, 0.5]) { s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })) } })()`, { gesture: true })
    assert.equal(await level(), 0.5)
    await click('#undo')
    await waitFor('undo', async () => (await level()) === before)
    assert.equal(await beat(), began, 'one step took the whole drag back and no more')
    await click('#redo')
    await waitFor('redo', async () => (await level()) === 0.5)
    await waitFor('the song to be kept', async () => (await songs()).includes(title))
    lines.push(`Simple page: ${title} began with a beat that was heard, its squares changed it, five moves of a slider were one step, and it kept itself`)

    await click('#voice')
    await status('recording', /^Recording\./)
    await sleep(1500)
    await click('#voice')
    await status('the recording', /^Kept your recording/)
    await click('#undo')
    await waitFor('the recording to go', async () => !(await project('tracks')).some(t => /^(Recording|Microphone)/.test(t.label)))
    assert.equal(await level(), 0.5, 'undoing a recording takes back only the recording')
    await click('#undo')
    await waitFor('the step before the recording to be the slider', async () => (await level()) === before, 3000)
    await click('#redo')
    await waitFor('the slider again', async () => (await level()) === 0.5)
    await click('#redo')
    await waitFor('the recording to return', async () => (await project('clips')).some(c => c.kind === 'audio'))
    const wrote = await music()
    await sleep(2500)

    await phone()
    assert.deepEqual(await songs(), [title], 'the song is there when the page is opened again')
    await click('#songs-mount .song-open')
    await status('the song again', /is ready\. Press Play\.$/)
    assert.deepEqual(await music(), wrote, 'and is as it was')
    assert.equal(await row(), 'AAAB', 'with its blocks')
    lines.push('It was there after the page was closed, with its recording')

    let had = await readdir(folder)
    await click('#send')
    const sent = await downloaded(had)
    assert.match(sent, /\.zip$/)
    await send('Emulation.clearDeviceMetricsOverride', {}, session)
    await send('Page.navigate', { url: `${base}/?studio&blank` }, session)
    await waitFor('the studio', () => evaluate('document.readyState === "complete" && !!document.querySelector("#openfile")'))
    await sleep(1000)
    await choose('#openfile', sent)
    await waitFor('the song in the studio', async () => (await project('clips')).length === wrote.clips.length && (await project('nodes')).length === wrote.nodes.length, 60000)
    await sleep(1000)
    assert.deepEqual(await music(), wrote, 'the studio has the song as it was sent')
    assert.equal(await project('info.title'), title)
    assert.deepEqual(await project('key'), { root: 0, scale: 'major' }, 'with its key')
    await evaluate(`(() => { const t = document.querySelector('#tempo'); t.value = '97'; t.dispatchEvent(new Event('change', { bubbles: true })) })()`, { gesture: true })
    await waitFor('the new speed', async () => (await project('transport')).tempoPoints[0].bpm === 97)
    had = await readdir(folder)
    await click('#save')
    const finished = await downloaded(had)
    lines.push('The studio opened the file that was sent, unchanged, and saved it at another speed')

    await phone()
    await choose('#song-file', finished)
    await status('the finished song', /is ready\. Press Play\.$/)
    assert.equal((await project('transport')).tempoPoints[0].bpm, 97)
    assert.deepEqual(await music(), wrote, 'nothing else about it is changed')
    await click('#main .card [id^=beat-]')
    await click('.beat-bars button:nth-child(2)')
    assert.equal(await evaluate(`document.querySelector('${square('Tom, beat 4 and a half')}').getAttribute('aria-pressed')`), 'true', 'its beat is on the grid again')
    await evaluate('history.back()')
    await waitFor('the instruments first', () => evaluate('document.querySelector("#beat").hidden'))
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".card [id^=beat-]")].filter(b => !b.hidden).map(b => b.textContent)'), ['Change the beat in A', 'Change the notes in A', 'Change the chords in A', 'Change the notes in A'], 'every part has its grid again')
    await waitFor('the instruments', () => evaluate('!document.querySelector("#instruments").hidden && document.querySelector("#beat").hidden'))
    await click('#home-back')
    await waitFor('the songs', () => evaluate('!document.querySelector("#home").hidden && document.activeElement.id === "new-song"'))
    await waitFor('both songs', async () => (await songs()).length === 2)
    assert.deepEqual((await songs()).sort(), [title, `${title} 2`], 'the one on the phone is not written over')

    await click(`[aria-label="Delete ${title}"]`)
    await waitFor('the deletion', async () => (await songs()).length === 1)
    assert.equal(await evaluate('document.activeElement.tagName'), 'SUMMARY', 'the focus is not lost with the row')
    await click('#songs summary')
    await click(`[aria-label="Bring back ${title}"]`)
    await waitFor('the song to be back', async () => (await songs()).length === 2)
    const { scroll, width, small } = await evaluate(`({ scroll: document.documentElement.scrollWidth, width: innerWidth, small: [...document.querySelectorAll('button, summary, input:not(.visually-hidden)')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 44).map(e => e.id || e.textContent) })`)
    assert.ok(scroll <= width, `the page is ${scroll}px wide on a ${width}px screen`)
    lines.push('The simple page opened that beside its own copy, and a deleted song came back')
    if (small.length) lines.push(`Under 44px high: ${small.join(', ')}`)
    return { code: 0, lines }
  })
  for (const line of result.lines) console.log(line)
  process.exitCode = result.code
} finally { await rm(folder, { recursive: true, force: true }) }
