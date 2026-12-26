// tests/host/partSounds.test.js
//
// Every sound the simple page offers for a part, played by the real plugin through the offline host: each is heard, each is another sound than the rest, and none is so
// much louder or quieter than the first that pressing it moves the balance of the song.
import { describe, it, expect, beforeAll } from 'vitest'
import { resolve } from 'node:path'
import { parseText } from '../../src/rdf/parse.js'
import { PluginLoader } from '../../src/host/PluginLoader.js'
import { detectCapabilities } from '../../src/host/Capabilities.js'
import { Engine } from '../../src/engine/Engine.js'
import { OpDispatcher } from '../../src/ops/OpDispatcher.js'
import { shapeValidatorFromFile } from '../../src/validate/files.js'
import { OfflineContext, OfflineWorkletNode, sitePlugins } from '../../src/testing/OfflineHost.js'
import { renderChain } from '../../src/testing/ChainRender.js'
import { PARTS, phraseOf, soundSettings } from '../../src/model/SongParts.js'

const root = resolve(import.meta.dirname, '../..')
const SITE = 'https://site.test/jigdaw/'
const KEY = { root: 0, scale: 'major' }

describe('the sounds of the parts', () => {
  let validator
  beforeAll(async () => { validator = await shapeValidatorFromFile(resolve(root, 'vocabs/shapes.ttl')) })

  async function peakOf (part, sound) {
    const site = sitePlugins(SITE, resolve(root, 'plugins'))
    const loader = new PluginLoader({ fetch: site.fetch, parse: parseText, validator, capabilities: detectCapabilities({ WebAssembly }), processorUrl: site.processorUrl })
    const engine = new Engine({ context: new OfflineContext({ sampleRate: 48000 }), loader, AudioWorkletNode: OfflineWorkletNode })
    const d = new OpDispatcher({ engine })
    const { ok, trackId, nodeId, message } = await d.addPlugin(`${SITE}plugins/${part.plugin}/`, {})
    expect(ok, message).toBe(true)
    const { ports } = d.engineNode(nodeId).profile
    const settings = soundSettings(part, sound, symbol => ports.find(p => p.symbol === symbol)?.defaultValue)
    for (const [symbol, value] of Object.entries(settings)) {
      const set = d.setParameter(nodeId, symbol, value)
      expect([set.ok, set.value], `${symbol} of ${sound.name}: ${set.message}`).toEqual([true, value])
    }
    d.apply([{ op: 'addClip', track: trackId, kind: 'midi', startBeat: 0, lengthBeats: 8, notes: phraseOf(part, KEY, 8) }])
    return (await renderChain(d, engine, { quanta: 1125 })).get(trackId)
  }

  for (const part of PARTS) {
    it(`${part.name}: each is heard, about as loud as the first`, async () => {
      const peaks = []
      for (const sound of part.sounds) peaks.push(await peakOf(part, sound))
      const decibels = peaks.map(p => Math.round(20 * Math.log10(p / peaks[0]) * 10) / 10)
      const said = part.sounds.map((s, i) => `${s.name} ${decibels[i]}`).join(', ')
      expect(Math.max(...decibels.map(Math.abs)), said).toBeLessThanOrEqual(3)
      // To the sample, two sounds that are the same have the same peak.
      expect(new Set(peaks).size, said).toBe(part.sounds.length)
    }, 60000)
  }
})
