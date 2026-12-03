const INT16_MAX = 32_767
const INT16_MIN = -32_768
const INT16_SCALE = 32_768

/**
 * Converts float samples (-1..1) to the signed 16-bit PCM whisper.cpp reads,
 * padding with silence up to `minSamples` because the model rejects very short input.
 */
export function toPcm16(samples: Float32Array, minSamples: number): ArrayBuffer {
  const pcm = new Int16Array(Math.max(samples.length, minSamples))
  samples.forEach((sample, index) => {
    pcm[index] = Math.max(INT16_MIN, Math.min(INT16_MAX, Math.round(sample * INT16_SCALE)))
  })
  return pcm.buffer
}

/** Whole-segment annotations such as "[BLANK_AUDIO]", "(música)" or "*risos*". */
const SOUND_ANNOTATION = /^(\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫\s]+)$/u

/**
 * True when the model described a sound instead of transcribing words, which
 * it does for silence, music and noise. Those segments are dropped.
 */
export function isNonSpeech(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.length === 0 || SOUND_ANNOTATION.test(trimmed)
}
