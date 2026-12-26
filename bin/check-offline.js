// bin/check-offline.js
//
// A song begun with no signal, in a real Chrome, by somebody who has never made one: the simple page is opened once so that it is kept, the server is stopped, and
// the page is opened again, a new song started, every part added and heard, and the song kept. The server is really gone, because a network switched off in the
// browser's tools is switched off for the page and not for its service worker.
//
//   npm run check:offline   exit 0 all of that holds, 1 it does not, 3 Chrome is not available
import assert from 'node:assert/strict'
import { withChrome, waitFor } from './chrome-session.js'

const result = await withChrome(async ({ base, send, session, evaluate, stopServer }) => {
  const click = async selector => assert.ok(await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e || !e.getClientRects().length) return false; e.click(); return true })()`, { gesture: true }), `${selector} could be pressed`)
  const heard = () => evaluate('document.querySelectorAll("#meter .on, #meter .hot").length > 1')
  const open = async () => {
    await send('Page.navigate', { url: `${base}/simple.html` }, session)
    await waitFor('the page', () => evaluate('document.querySelectorAll(".tunes button").length > 0'))
  }
  await open()
  await waitFor('the page to be kept', () => evaluate('navigator.serviceWorker.getRegistration().then(r => r?.active?.state === "activated")'), 30000)
  assert.equal(await evaluate('caches.has("jiggy-runtime").then(async has => has && (await (await caches.open("jiggy-runtime")).keys()).some(k => k.url.includes("/plugins/")))'), false, 'no plugin has been opened')

  await stopServer()
  await assert.rejects(fetch(base), 'the server is gone')
  await open()
  await click('#new-song')
  await waitFor('the beat', () => evaluate('document.querySelectorAll(".steps button").length === 40'), 20000)
  await waitFor('the beat to be heard', heard, 15000)
  for (const part of ['bass', 'chords', 'tune']) {
    await click('#beat-back')
    await click(`[aria-label="Add ${part}"]`)
    await waitFor(part, () => evaluate('!document.querySelector("#beat").hidden'), 20000)
  }
  await click('.steps button')
  await waitFor('the song to be kept', () => evaluate('document.querySelectorAll("#songs-mount .song-open").length === 1'))
  assert.doesNotMatch(await evaluate('document.querySelector("#status").textContent'), /wrong/)
  await open()
  await click('#songs-mount .song-open')
  await waitFor('the song again', async () => /is ready\. Press Play\.$/.test(await evaluate('document.querySelector("#status").textContent')), 20000)
  assert.equal(await evaluate('window.__jigdaw.dispatcher.project.tracks.length'), 4)
  return { code: 0, lines: ['With the server stopped, the page opened, a new song was heard, every part went in, and the song was there when the page was opened again'] }
})
for (const line of result.lines) console.log(line)
process.exitCode = result.code
