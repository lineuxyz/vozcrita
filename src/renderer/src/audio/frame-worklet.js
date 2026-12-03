// Runs on the audio thread. Collects the mono input into fixed frames of 30 ms
// (480 samples at 16 kHz) and posts each one to the interface.
//
// Plain JavaScript on purpose: the browser loads this file as its own module.
// It reuses one buffer because code on the audio thread must not allocate per
// sample; `postMessage` copies the frame, so the reuse is not visible outside.

const FRAME_SAMPLES = 480

class FrameProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Float32Array(FRAME_SAMPLES)
    this.filled = 0
  }

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true

    for (let index = 0; index < channel.length; index += 1) {
      this.frame[this.filled] = channel[index]
      this.filled += 1
      if (this.filled === FRAME_SAMPLES) {
        this.port.postMessage(this.frame)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('vozcrita-frames', FrameProcessor)
