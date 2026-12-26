// src/ops/UnheardLoops.js
//
// Says when an edit leaves a feedback loop that nothing hears. A track sends its fader what feeds nothing else (EngineWiring.js), and in a loop every
// plugin feeds another, so a loop is heard only through a plugin outside it. It is allowed, being on the way to one that is.

export class UnheardLoops {
  // As of the last edit, so that each is said once.
  #known = new Set()

  /** In words, each loop in `compiled` that was not there or was heard at the last edit. */
  said (compiled, { project, labelOf }) {
    // One inside a composite is its author's, and its plugins are not nodes of the project.
    const loops = new Map(compiled.unheardLoops.filter(loop => loop.every(id => project.node(id))).map(loop => [[...loop].sort().join(' '), loop]))
    const fresh = [...loops].filter(([key]) => !this.#known.has(key)).map(([, loop]) => loop)
    this.#known = new Set(loops.keys())
    const name = id => project.node(id).label ?? labelOf(id) ?? id
    return fresh.map(loop => loop.length === 1
      ? `${name(loop[0])} feeds only itself, so it is not heard. Connect it to a plugin outside the loop as well.`
      : `${loop.map(name).join(' and ')} feed only each other, so they are not heard. Connect one of them to a plugin outside the loop as well.`)
  }
}
