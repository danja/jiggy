// web/app/Encoders.js
//
// The encoders of the file types a page cannot write by itself, from web/encoders/. Each is some hundreds of kilobytes and few exports need
// one, so it is loaded when it is first wanted, and before the render, which may be long.
import { LOSSY } from '../../src/model/ExportOptions.js'

const loading = new Map()

function load (url) {
  if (!loading.has(url)) {
    const module = (async () => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`${url} answered ${response.status}`)
      return WebAssembly.compile(await response.arrayBuffer())
    })()
    loading.set(url, module)
    // One that failed is asked for again next time.
    module.catch(() => loading.delete(url))
  }
  return loading.get(url)
}

/** The compiled modules that files in these formats need, by file type. */
export async function encodersFor (document, formats) {
  const types = [...new Set(formats.map(f => f.fileType))].filter(type => LOSSY.includes(type))
  return Object.fromEntries(await Promise.all(types.map(async type => [
    type, await load(new URL(`encoders/${type}.wasm`, document.baseURI).href).catch(error => { throw new Error(`The ${type.toUpperCase()} encoder did not load: ${error.message}`) })
  ])))
}
