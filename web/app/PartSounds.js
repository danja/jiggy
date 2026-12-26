// web/app/PartSounds.js
//
// The few sounds of a part of a song, on the simple page (src/model/SongParts.js). Which one it has is read from the settings of its instrument, so one that was changed by its
// controls or in the studio is none of them, and nothing is stored to say so.
import { soundSettings } from '../../src/model/SongParts.js'

const NEAR = 1e-6

/** `beats` is from web/app/Beat.js, which knows the parts. */
export function createPartSounds (ctx, { beats }) {
  /** The instrument of a track that is a part, or null where it is another part's or another instrument, whose settings these are not. */
  function instrument (trackId) {
    const { project } = ctx.dispatcher
    const part = beats.offers(trackId)?.part
    const node = project.node(project.track(trackId)?.midiInput)
    if (!part || !node || !new URL(node.pluginIri).pathname.endsWith(`/plugins/${part.plugin}/`)) return null
    const { ports } = ctx.dispatcher.engineNode(node.id).profile
    return { part, node, usual: symbol => ports.find(port => port.symbol === symbol).defaultValue }
  }

  return {
    /** `[{ name, on }]` for a track, or none. */
    offers (trackId) {
      const found = instrument(trackId)
      if (!found) return []
      const { part, node, usual } = found
      return part.sounds.map(sound => ({
        name: sound.name,
        on: Object.entries(soundSettings(part, sound, usual)).every(([symbol, value]) => Math.abs((node.settings.get(symbol) ?? usual(symbol)) - value) < NEAR)
      }))
    },
    /** One step to undo, and heard at once. */
    choose (trackId, name) {
      const { part, node, usual } = instrument(trackId)
      const settings = soundSettings(part, part.sounds.find(sound => sound.name === name), usual)
      const refused = ctx.history.edit(`sound ${trackId} ${name}`, `${part.name}: ${name}`, d =>
        Object.entries(settings).map(([symbol, value]) => d.setParameter(node.id, symbol, value)).find(result => !result.ok))
      if (refused) { ctx.log(refused.message, 'error'); return }
      if (!ctx.transport.playing()) ctx.transport.play().catch(error => ctx.log(error.message, 'error'))
    }
  }
}
