import { SAMPLE_RATE_HZ } from './session'

/**
 * Cuts a live audio stream into stretches of speech by loudness, so each
 * stretch can be transcribed while the person keeps talking and the silences
 * between them are measured as pauses.
 *
 * It is a pure reducer: `feedFrame(state, frame)` returns the next state and,
 * when an utterance has just ended, the chunk of audio that contained it.
 */

export interface SegmenterConfig {
  readonly sampleRateHz: number
  /** A frame is speech when it is this many times louder than the background. */
  readonly speechRatio: number
  /** Loudness (RMS, 0..1) below which nothing counts as speech, however quiet the room. */
  readonly minSpeechLevel: number
  /** Once speaking, a frame stays "voiced" down to this fraction of the start threshold. */
  readonly releaseRatio: number
  /** Silence that ends an utterance. */
  readonly endSilenceMs: number
  /** Utterances with less voiced audio than this are discarded as clicks. */
  readonly minSpeechMs: number
  /** Longest chunk handed to the speech model, which works on 30-second windows. */
  readonly maxSpeechMs: number
  /** Audio kept from just before speech was detected, so first syllables are not clipped. */
  readonly preRollMs: number
  /** Trailing silence left on a chunk; the rest is trimmed. */
  readonly tailMs: number
  /** Span over which the quietest moment is taken as the background level. */
  readonly backgroundWindowMs: number
}

export const DEFAULT_SEGMENTER_CONFIG: SegmenterConfig = {
  sampleRateHz: SAMPLE_RATE_HZ,
  speechRatio: 3,
  minSpeechLevel: 0.01,
  releaseRatio: 0.6,
  endSilenceMs: 600,
  minSpeechMs: 200,
  maxSpeechMs: 25_000,
  preRollMs: 300,
  tailMs: 200,
  backgroundWindowMs: 1500
}

export interface SpeechChunk {
  /** Offset of the chunk's first sample from the start of the stream. */
  readonly startMs: number
  readonly samples: Float32Array
}

interface TimedLevel {
  readonly level: number
  readonly durationMs: number
}

export interface SegmenterState {
  readonly speaking: boolean
  /** Samples consumed since the stream began. */
  readonly elapsedSamples: number
  /** Recent frames kept while silent, to prepend when speech starts. */
  readonly preRoll: readonly Float32Array[]
  /** Frames of the utterance in progress. */
  readonly utterance: readonly Float32Array[]
  readonly utteranceStartSample: number
  readonly voicedMs: number
  readonly silenceRunMs: number
  /** Loudness of recent frames, newest last, covering the background window. */
  readonly recentLevels: readonly TimedLevel[]
}

export interface SegmenterStep {
  readonly state: SegmenterState
  /** Present when an utterance just ended (or was force-split for length). */
  readonly chunk: SpeechChunk | null
  /** Loudness of this frame (RMS, 0..1), for drawing a meter. */
  readonly level: number
  readonly speaking: boolean
}

export function createSegmenterState(): SegmenterState {
  return {
    speaking: false,
    elapsedSamples: 0,
    preRoll: [],
    utterance: [],
    utteranceStartSample: 0,
    voicedMs: 0,
    silenceRunMs: 0,
    recentLevels: []
  }
}

function rootMeanSquare(frame: Float32Array): number {
  if (frame.length === 0) return 0
  const sumOfSquares = frame.reduce((sum, sample) => sum + sample * sample, 0)
  return Math.sqrt(sumOfSquares / frame.length)
}

function totalSamples(frames: readonly Float32Array[]): number {
  return frames.reduce((count, frame) => count + frame.length, 0)
}

function samplesToMs(samples: number, config: SegmenterConfig): number {
  return (samples / config.sampleRateHz) * 1000
}

function msToSamples(ms: number, config: SegmenterConfig): number {
  return Math.round((ms / 1000) * config.sampleRateHz)
}

function concatenate(frames: readonly Float32Array[], length = totalSamples(frames)): Float32Array {
  const joined = new Float32Array(length)
  frames.reduce((offset, frame) => {
    const room = length - offset
    if (room <= 0) return offset
    joined.set(room >= frame.length ? frame : frame.subarray(0, room), offset)
    return offset + frame.length
  }, 0)
  return joined
}

/** Keeps the newest frames whose combined length fits in `maxSamples`. */
function keepNewest(frames: readonly Float32Array[], maxSamples: number): Float32Array[] {
  const kept = frames.reduceRight<{ frames: Float32Array[]; samples: number }>(
    (accumulated, frame) =>
      accumulated.samples >= maxSamples
        ? accumulated
        : { frames: [frame, ...accumulated.frames], samples: accumulated.samples + frame.length },
    { frames: [], samples: 0 }
  )
  return kept.frames
}

function rememberLevel(
  recent: readonly TimedLevel[],
  entry: TimedLevel,
  windowMs: number
): TimedLevel[] {
  const appended = [...recent, entry]
  const covered = appended.reduce((total, item) => total + item.durationMs, 0)
  const excess = covered - windowMs
  if (excess <= 0) return appended

  // Drop the oldest entries that are no longer needed to cover the window.
  const dropped = appended.reduce<{ skip: number; remaining: number }>(
    (accumulated, item) =>
      accumulated.remaining >= item.durationMs
        ? { skip: accumulated.skip + 1, remaining: accumulated.remaining - item.durationMs }
        : { skip: accumulated.skip, remaining: -1 },
    { skip: 0, remaining: excess }
  )
  return appended.slice(dropped.skip)
}

/**
 * Background loudness: the quietest recent moment. Speech dips between
 * syllables, a fan or hum does not, so a steady noise raises this level and
 * stops being mistaken for speech. Unknown until a full window has been heard.
 */
function backgroundLevel(recent: readonly TimedLevel[], config: SegmenterConfig): number {
  const covered = recent.reduce((total, item) => total + item.durationMs, 0)
  if (covered < config.backgroundWindowMs) return 0
  return recent.reduce((lowest, item) => Math.min(lowest, item.level), Infinity)
}

function speechThreshold(recent: readonly TimedLevel[], config: SegmenterConfig): number {
  return Math.max(config.minSpeechLevel, backgroundLevel(recent, config) * config.speechRatio)
}

function toChunk(
  frames: readonly Float32Array[],
  startSample: number,
  trimSamples: number,
  config: SegmenterConfig
): SpeechChunk {
  const length = Math.max(0, totalSamples(frames) - trimSamples)
  return { startMs: samplesToMs(startSample, config), samples: concatenate(frames, length) }
}

function silentStep(
  state: SegmenterState,
  frame: Float32Array,
  recentLevels: TimedLevel[],
  isLoud: boolean,
  frameMs: number,
  config: SegmenterConfig
): Pick<SegmenterStep, 'state' | 'chunk'> {
  const elapsedSamples = state.elapsedSamples + frame.length

  if (!isLoud) {
    const preRoll = keepNewest([...state.preRoll, frame], msToSamples(config.preRollMs, config))
    return { chunk: null, state: { ...state, elapsedSamples, preRoll, recentLevels } }
  }

  return {
    chunk: null,
    state: {
      ...state,
      speaking: true,
      elapsedSamples,
      preRoll: [],
      utterance: [...state.preRoll, frame],
      utteranceStartSample: state.elapsedSamples - totalSamples(state.preRoll),
      voicedMs: frameMs,
      silenceRunMs: 0,
      recentLevels
    }
  }
}

function speakingStep(
  state: SegmenterState,
  frame: Float32Array,
  recentLevels: TimedLevel[],
  isVoiced: boolean,
  frameMs: number,
  config: SegmenterConfig
): Pick<SegmenterStep, 'state' | 'chunk'> {
  const elapsedSamples = state.elapsedSamples + frame.length
  const utterance = [...state.utterance, frame]
  const voicedMs = isVoiced ? state.voicedMs + frameMs : state.voicedMs
  const silenceRunMs = isVoiced ? 0 : state.silenceRunMs + frameMs
  const idle: SegmenterState = {
    ...createSegmenterState(),
    elapsedSamples,
    recentLevels
  }

  if (silenceRunMs >= config.endSilenceMs) {
    const trimSamples = msToSamples(Math.max(0, silenceRunMs - config.tailMs), config)
    const chunk =
      voicedMs >= config.minSpeechMs
        ? toChunk(utterance, state.utteranceStartSample, trimSamples, config)
        : null
    return { chunk, state: idle }
  }

  if (samplesToMs(totalSamples(utterance), config) >= config.maxSpeechMs) {
    return {
      chunk: toChunk(utterance, state.utteranceStartSample, 0, config),
      state: { ...idle, speaking: true, utteranceStartSample: elapsedSamples }
    }
  }

  return {
    chunk: null,
    state: { ...state, elapsedSamples, utterance, voicedMs, silenceRunMs, recentLevels }
  }
}

export function feedFrame(
  state: SegmenterState,
  frame: Float32Array,
  config: SegmenterConfig = DEFAULT_SEGMENTER_CONFIG
): SegmenterStep {
  const level = rootMeanSquare(frame)
  const frameMs = samplesToMs(frame.length, config)
  const threshold = speechThreshold(state.recentLevels, config)
  const recentLevels = rememberLevel(
    state.recentLevels,
    { level, durationMs: frameMs },
    config.backgroundWindowMs
  )

  const step = state.speaking
    ? speakingStep(
        state,
        frame,
        recentLevels,
        level > threshold * config.releaseRatio,
        frameMs,
        config
      )
    : silentStep(state, frame, recentLevels, level > threshold, frameMs, config)

  return { ...step, level, speaking: step.state.speaking }
}

/** Call when the recording stops: returns the utterance in progress, if it is long enough. */
export function flushSegmenter(
  state: SegmenterState,
  config: SegmenterConfig = DEFAULT_SEGMENTER_CONFIG
): SpeechChunk | null {
  if (!state.speaking || state.voicedMs < config.minSpeechMs) return null
  return toChunk(state.utterance, state.utteranceStartSample, 0, config)
}
