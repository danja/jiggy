// tests/host/ForeignPlugin.test.js
//
// The stages of loading a foreign plugin once its container is verified: where the runtime comes from, that a context has one of it,
// and that everything runs in the document it is given. A real Web Audio Module goes through the same code in bin/check-wam.js.
import { describe, it, expect } from 'vitest'
import { loadForeignPlugin } from '../../src/host/ForeignPlugin.js'
import { ForeignTrust } from '../../src/host/ForeignTrust.js'
import { digestOf } from '../../src/host/Integrity.js'
import { writeZip } from '../../src/host/Zip.js'

const container = writeZip([{ name: 'index.js', bytes: new TextEncoder().encode('not run here') }])
const integrity = await digestOf(container, 'sha384')

function setup () {
  const profile = {
    kind: 'foreign', iri: 'https://e.org/wam/', label: 'Delay', foreignFormat: 'http://purl.org/stuff/jigdaw/WebAudioModule', entryPoint: 'index.js',
    container: { iri: 'https://e.org/wam/#c', location: 'https://e.org/wam/d.wam', integrity }
  }
  const trust = new ForeignTrust()
  trust.consent(profile.iri, integrity)
  const imported = []
  const added = []
  const groups = []
  const failing = new Set()
  const place = {
    importModule: async url => {
      imported.push(url)
      if (failing.delete(url)) throw new Error('not now')
      if (url.endsWith('wam-host.js')) return { default: async () => { groups.push(`group-${groups.length}`); return [groups.at(-1), 'key'] } }
      return { default: class {
        static isWebAudioModuleConstructor = true
        static async createInstance (group) { return { group, audioNode: { getCompensationDelay: async () => 128 } } }
      } }
    }
  }
  const adopted = []
  const adapters = { wam: async () => ({ adoptWamNode: async (wam, options) => { adopted.push([wam.group, options]); return 'node' }, foreignProfile: async p => p }) }
  const origin = { scope: '/jiggy/foreign/', install: async () => '/jiggy/foreign/abc/' }
  const context = () => ({ audioWorklet: { addModule: async url => { added.push(url) } } })
  const load = (into, options = {}) => loadForeignPlugin(profile, into, {
    trust, origin, place, adapters, fetch: async () => new Response(container), ...options
  })
  return { load, context, imported, added, groups, adopted, failing, place }
}

describe('loading a foreign plugin', () => {
  it('takes the runtime from beside the containers, wherever the page is, and imports in the document it is given', async () => {
    const { load, context, imported, added, adopted, place } = setup()
    const loaded = await load(context(), { state: { a: 1 } })
    expect(imported).toEqual(['/jiggy/foreign/abc/index.js', '/jiggy/foreign/wam-host.js'])
    expect(added).toEqual(['/jiggy/foreign/wam-events.js'])
    expect(adopted).toEqual([['group-0', { state: { a: 1 }, place }]])
    expect(loaded).toMatchObject({ kind: 'foreign', node: 'node', ready: { latencyFrames: 128 } })
  })

  it('starts one group for a context however many load at once, and another for another', async () => {
    const { load, context, groups } = setup()
    const live = context()
    await Promise.all([load(live), load(live)])
    expect(groups).toHaveLength(1)
    await load(context())
    expect(groups).toHaveLength(2)
  })

  it('tries the runtime again after it could not be had', async () => {
    const { load, context, failing, groups } = setup()
    failing.add('/jiggy/foreign/wam-host.js')
    const live = context()
    await expect(load(live)).rejects.toThrow(/not now/)
    await load(live)
    expect(groups).toHaveLength(1)
  })
})
