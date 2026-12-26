// src/host/Pause.js

/** Let the page do what waits. A message and not a timer, which a browser holds back in a page out of sight. */
export const pause = () => new Promise(resolve => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => { port1.close(); resolve() }
  port2.postMessage(null)
})
