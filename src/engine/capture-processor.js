// src/engine/capture-processor.js
//
// One track's take, captured where it sounds: this sits after the track's
// fader and panner with its output dropped, so what it hears is the mix the
// speakers get, and posts what it hears to the main thread in per-quantum
// chunks the take builder assembles.
//
// The real-time rules apply in full: process() allocates nothing. Buffers
// arrive with the start message, are filled and transferred back one per
// quantum with no wrapper object, and return by a later message when the main
// thread has copied them out. A quantum that arrives with the pool empty is
// counted and skipped rather than allocated for: a dropout the stopped
// message reports beats a pause the listener cannot see. The two messages
// outside the steady path, start/stop bookkeeping and the final stopped
// report, allocate small short-lived objects on event boundaries, never
// inside the per-quantum loop.

const FRAMES = 128

class CaptureProcessor extends AudioWorkletProcessor {
  constructor (options) {
    super(options)
    // Empty interleaved stereo buffers, lent by the main thread.
    this.empty = []
    this.active = false
    this.dropped = 0
    this.port.onmessage = event => this.handle(event.data)
  }

  handle (message) {
    if (!message || typeof message.type !== 'string') return
    if (message.type === 'start') {
      for (const buffer of message.buffers ?? []) this.empty.push(new Float32Array(buffer))
      this.active = true
      this.dropped = 0
    } else if (message.type === 'return') {
      if (message.buffer instanceof ArrayBuffer) this.empty.push(new Float32Array(message.buffer))
    } else if (message.type === 'stop') {
      this.active = false
      this.port.postMessage({ type: 'stopped', dropped: this.dropped })
    }
    // Unknown types are ignored, messaging.md section 1.
  }

  process (inputs) {
    if (this.active) {
      const input = inputs[0]
      const buffer = this.empty.pop()
      if (!buffer) {
        this.dropped += 1
        return true
      }
      const left = input?.[0]
      const right = input?.[1] ?? left
      const frames = Math.min(FRAMES, left?.length ?? 0)
      for (let i = 0; i < frames; i++) {
        buffer[i * 2] = left ? left[i] : 0
        buffer[i * 2 + 1] = right ? right[i] : 0
      }
      // Short takes pad the rest with silence further down the line; the
      // worklet never learns the take length, so it always posts full quanta.
      for (let i = frames; i < FRAMES; i++) {
        buffer[i * 2] = 0
        buffer[i * 2 + 1] = 0
      }
      // The buffer itself, transferred, with no wrapper: arrival order is the
      // take order, so no sequence number is needed and none is allocated.
      this.port.postMessage(buffer, [buffer.buffer])
    }
    return true
  }
}

registerProcessor('jigdaw-capture', CaptureProcessor)

// An offline render needs the source's channel count, which cannot be inferred
// from sample values. A stereo signal can have identical left and right channels.
class CaptureLayoutProcessor extends AudioWorkletProcessor {
  process (inputs, outputs) {
    outputs[0][0].fill(inputs[0].length)
    return true
  }
}

registerProcessor('jigdaw-capture-layout', CaptureLayoutProcessor)

// A stretch of several stereo signals in one pass, one input for each.
class RangeCapture extends AudioWorkletProcessor {
  constructor ({ numberOfInputs, processorOptions: { start, end } }) {
    super()
    this.start = start
    this.end = end
    this.channels = Array.from({ length: 2 * numberOfInputs }, () => new Float32Array(end - start))
    this.transfer = this.channels.map(channel => channel.buffer)
  }

  process (inputs, outputs) {
    if (!this.channels) return false
    const first = Math.max(this.start, currentFrame)
    const last = Math.min(this.end, currentFrame + outputs[0][0].length)
    if (first >= last) return true
    for (let channel = 0; channel < this.channels.length; channel++) {
      const source = inputs[channel >> 1][channel & 1]
      if (!source) continue
      const target = this.channels[channel]
      for (let frame = first; frame < last; frame++) target[frame - this.start] = source[frame - currentFrame]
    }
    if (last === this.end) {
      this.port.postMessage(this.channels, this.transfer)
      this.channels = null
      return false
    }
    return true
  }
}

registerProcessor('jigdaw-range-capture', RangeCapture)

// The same, handed over a piece at a time, for a whole song that is measured as it renders and never held. Only for an offline render: it makes new buffers for each
// piece, as the ones it filled have gone to the page. The page takes them before it lets the render go on, so few are ever waiting.
class RangeStream extends AudioWorkletProcessor {
  constructor ({ numberOfInputs, processorOptions: { start, end, piece } }) {
    super()
    Object.assign(this, { start, end, piece, count: 2 * numberOfInputs, filled: 0 })
    this.renew(Math.min(piece, end - start))
  }

  renew (frames) { this.channels = Array.from({ length: this.count }, () => new Float32Array(frames)) }

  process (inputs, outputs) {
    if (!this.channels) return false
    const last = Math.min(this.end, currentFrame + outputs[0][0].length)
    for (let frame = Math.max(this.start, currentFrame); frame < last;) {
      const frames = Math.min(last - frame, this.channels[0].length - this.filled)
      for (let channel = 0; channel < this.count; channel++) {
        const source = inputs[channel >> 1][channel & 1]
        if (!source) continue
        for (let i = 0; i < frames; i++) this.channels[channel][this.filled + i] = source[frame - currentFrame + i]
      }
      this.filled += frames
      frame += frames
      if (this.filled < this.channels[0].length) continue
      this.port.postMessage({ channels: this.channels, done: frame === this.end }, this.channels.map(channel => channel.buffer))
      this.filled = 0
      if (frame === this.end) { this.channels = null; return false }
      this.renew(Math.min(this.piece, this.end - frame))
    }
    return true
  }
}

registerProcessor('jigdaw-range-stream', RangeStream)
