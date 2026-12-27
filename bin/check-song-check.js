// bin/check-song-check.js
//
// The musical checks of a song in a real Chrome, asked for by an agent through the bridge: a song of two parts and two sections, rendered and measured as it renders, against
// the same sound measured from files by bin/song-check.js. A streaming capture has no stand-in that would show a lost or doubled piece, and this does.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createBridge, MCP_PATH } from '../src/mcp/BridgeServer.js'
import { readHostConfig } from '../src/host/HostConfig.js'
import { encodeWav } from '../src/host/Wav.js'
import { checkSongFiles } from './song-check.js'
import { withChrome, waitFor } from './chrome-session.js'

const config = readHostConfig(JSON.parse(await readFile(new URL('../web/host.json', import.meta.url), 'utf8')))
const bridge = createBridge({ callTimeoutMs: config.bridgeCallTimeoutMs })
const port = await bridge.listen(config.bridgePort)
const client = new Client({ name: 'song-check', version: '1' })
async function call (name, args = {}) {
  const result = JSON.parse((await client.callTool({ name, arguments: args })).content[0].text)
  assert.equal(result.ok, true, `${name}: ${result.error}`)
  return result
}

const RATE = 48000
const BARS = 16
/** A blip at each of `times` in seconds, over 16 bars of two seconds. */
function blips (times, hz, level, decay) {
  const samples = new Float32Array(2 * BARS * RATE)
  for (const time of times) for (let i = 0, at = Math.round(time * RATE); i < 4 * decay * RATE && at + i < samples.length; i++) samples[at + i] += level * Math.exp(-i / (decay * RATE)) * Math.sin(2 * Math.PI * hz * i / RATE)
  return encodeWav([samples, samples], RATE, { float: true })
}
const every = (step, from = 0) => Array.from({ length: Math.ceil((2 * BARS - from) / step) }, (_, i) => from + i * step)
const files = {
  // Two a bar, and under the other from the ninth bar on.
  Quiet: blips(every(1), 1000, 0.01, 0.5),
  Loud: blips(every(0.5, 16), 1050, 0.4, 0.4)
}

const folder = await mkdtemp(join(tmpdir(), 'jiggy-song-check-'))
try {
  const result = await withChrome(async ({ send, session, evaluate, base }) => {
    await send('Page.navigate', { url: `${base}/?blank&studio` }, session)
    await waitFor('studio', () => evaluate('!!window.jigdaw?.mcp'))
    await evaluate(`(() => {
      const step = document.querySelector('#show-step')
      step.value = 'advanced'
      step.dispatchEvent(new Event('change', { bubbles: true }))
      document.querySelector('#bridge-token').value = ${JSON.stringify(bridge.token)}
      document.querySelector('#bridgebar').requestSubmit()
    })()`, { gesture: true })
    await waitFor('pairing', () => bridge.connected)
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}${MCP_PATH}`)))
    for (const [label, bytes] of Object.entries(files)) {
      const { trackId } = await call('track_add', { label })
      // Too large for the bridge, so the page is given it directly.
      const source = await evaluate(`fetch('data:audio/wav;base64,${Buffer.from(bytes).toString('base64')}').then(r => r.blob()).then(b => URL.createObjectURL(b))`)
      await call('clip_add_audio', { trackId, source, startBeat: 0, lengthBeats: 4 * BARS })
    }
    await call('region_add', { startBeat: 0, lengthBeats: 32, label: 'Verse' })
    const { revision } = await call('region_add', { startBeat: 32, lengthBeats: 32, label: 'Chorus' })

    const ask = async args => {
      for (;;) {
        const answer = await call('song_check', args)
        if (!answer.pending) return answer
      }
    }
    const heard = await ask({ expectedRevision: revision })
    assert.deepEqual(heard.sections.map(s => [s.name, s.fromBar, s.bars, s.parts.join()]), [['Verse', 1, 8, 'Quiet'], ['Chorus', 9, 8, 'Quiet,Loud']])
    assert.deepEqual(heard.sections[1].change.comeIn, ['Loud'])
    const masking = heard.hints.filter(h => h.check === 'masking')
    assert.deepEqual(masking.map(h => [h.part, h.sections.join()]), [['Quiet', 'Chorus']], JSON.stringify(heard.hints))

    await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(join(folder, `${name}.wav`), bytes)))
    const fromFiles = await checkSongFiles({
      bars: Array.from({ length: BARS }, (_, i) => ({ seconds: 2 * i, beats: 4 })), endSeconds: 2 * BARS,
      sections: [{ name: 'Verse', fromBar: 1, bars: 8 }, { name: 'Chorus', fromBar: 9, bars: 8 }], parts: Object.keys(files).map(name => ({ name, audio: `${name}.wav` }))
    }, folder)
    const plain = ({ loudness, sections, repetition, parts }) => ({ lufs: loudness.integratedLufs, range: loudness.rangeLu, sections, repetition, parts: parts.map(({ trackId, ...p }) => p) })
    assert.deepEqual(plain(heard), plain(fromFiles), 'the same song measured both ways')
    console.log(`Measured ${heard.seconds} seconds of a song as it rendered, the same in every figure as from its files`)

    const again = Date.now()
    await ask({})
    assert.ok(Date.now() - again < 1000, 'asked again for the same song, it is not rendered again')
    const cut = await ask({ sectionBars: 4 })
    assert.deepEqual(cut.sections.map(s => s.name), ['Bars 1 to 4', 'Bars 5 to 8', 'Bars 9 to 12', 'Bars 13 to 16'])
    assert.ok(cut.hints.some(h => h.check === 'contrast' && h.section === 'Bars 5 to 8'), 'two halves of a verse are the same')
    console.log('Named the part that is covered and the section that changes nothing')
    return { code: 0, lines: ['song check: all as expected'] }
  })
  for (const line of result.lines) console.log(line)
  process.exitCode = result.code
} catch (error) {
  console.error(`the check could not run: ${error.message}`)
  process.exitCode = 1
} finally {
  await client.close().catch(() => {})
  await bridge.close()
  await rm(folder, { recursive: true, force: true })
}
