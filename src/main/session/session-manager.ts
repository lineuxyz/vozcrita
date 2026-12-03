import { formatDialogue, paragraphsFromPauses } from '@shared/pauses'
import type { AudioChunk, SessionEvent, SessionResult, SessionStart } from '@shared/session'
import type { Settings } from '@shared/settings'
import { deriveTitle, meetingFallbackTitle } from '@shared/title'
import {
  UNDETERMINED_LANGUAGE,
  type NewTranscript,
  type TranscriptKind,
  type TranscriptSegment
} from '@shared/types'
import type { Polisher } from '../polish/polisher'
import type { SpeechEngine } from '../speech/speech-engine'
import type { TranscriptRepository } from '../storage/transcript-repository'
import { placeSegments } from './chunk-timing'
import { refineTranscript } from './refine'

export interface SessionDependencies {
  readonly speech: SpeechEngine
  readonly transcripts: TranscriptRepository
  readonly getSettings: () => Settings
  /** Returns null when there is no API key, so the session saves the raw text. */
  readonly getPolisher: () => Polisher | null
  readonly emit: (event: SessionEvent) => void
  readonly newId: () => string
  readonly now: () => number
  readonly logError: (message: string, error: unknown) => void
}

export interface FinishOptions {
  readonly durationMs: number
}

export interface SessionManager {
  start(kind: TranscriptKind): SessionStart
  /** Queues a stretch of speech for transcription; returns immediately. */
  pushAudio(sessionId: string, chunk: AudioChunk): void
  /** Waits for pending audio, polishes the text and saves the transcript. */
  finish(sessionId: string, options: FinishOptions): Promise<SessionResult>
  cancel(sessionId: string): void
  /** Drops every open session; used when the window that was recording goes away. */
  cancelAll(): void
}

interface SessionState {
  readonly kind: TranscriptKind
  /** Once finishing starts, no more audio is accepted. */
  readonly isFinishing: boolean
  readonly segments: readonly TranscriptSegment[]
  readonly queue: Promise<void>
  readonly chunkCount: number
  readonly failedChunks: number
  readonly firstFailure: unknown
  /** Samples heard in each language, to label the transcript with the main one. */
  readonly languageSamples: Readonly<Record<string, number>>
}

function byStartTime(segments: readonly TranscriptSegment[]): TranscriptSegment[] {
  return segments.toSorted((a, b) => a.startMs - b.startMs)
}

/** The language most of the audio was in, or null if the engine never named one. */
function mainLanguage(samples: Readonly<Record<string, number>>): string | null {
  const ranked = Object.entries(samples)
    .filter(([language]) => language !== 'auto')
    .toSorted(([, a], [, b]) => b - a)
  return ranked[0]?.[0] ?? null
}

export function createSessionManager(dependencies: SessionDependencies): SessionManager {
  const { speech, transcripts, getSettings, getPolisher, emit, newId, now, logError } = dependencies
  const sessions = new Map<string, SessionState>()

  function requireSession(sessionId: string): SessionState {
    const state = sessions.get(sessionId)
    if (!state) throw new Error(`Unknown session: ${sessionId}`)
    return state
  }

  /** Applies a change only if the session still exists (it may have been cancelled meanwhile). */
  function patchSession(sessionId: string, change: (state: SessionState) => SessionState): void {
    const state = sessions.get(sessionId)
    if (state) sessions.set(sessionId, change(state))
  }

  async function transcribeChunk(sessionId: string, chunk: AudioChunk): Promise<void> {
    // Audio queued for a recording that was discarded meanwhile is not worth the work.
    if (!sessions.has(sessionId)) return
    try {
      const result = await speech.transcribe({
        samples: chunk.samples,
        language: getSettings().language
      })
      const recognized = placeSegments(chunk, result.segments)

      if (!sessions.has(sessionId)) return

      patchSession(sessionId, (state) => ({
        ...state,
        segments: [...state.segments, ...recognized],
        languageSamples: {
          ...state.languageSamples,
          [result.language]: (state.languageSamples[result.language] ?? 0) + chunk.samples.length
        }
      }))
      recognized.forEach((segment) => emit({ type: 'segment', sessionId, segment }))
    } catch (error: unknown) {
      if (!sessions.has(sessionId)) return
      logError('Speech recognition failed for one chunk', error)
      patchSession(sessionId, (state) => ({
        ...state,
        failedChunks: state.failedChunks + 1,
        firstFailure: state.firstFailure ?? error
      }))
      emit({ type: 'chunk-failed', sessionId })
    }
  }

  function start(kind: TranscriptKind): SessionStart {
    const sessionId = newId()
    sessions.set(sessionId, {
      kind,
      isFinishing: false,
      segments: [],
      queue: Promise.resolve(),
      chunkCount: 0,
      failedChunks: 0,
      firstFailure: null,
      languageSamples: {}
    })
    return { sessionId, kind }
  }

  function pushAudio(sessionId: string, chunk: AudioChunk): void {
    const state = requireSession(sessionId)
    if (state.isFinishing) throw new Error(`Session ${sessionId} is already finishing`)
    sessions.set(sessionId, {
      ...state,
      chunkCount: state.chunkCount + 1,
      queue: state.queue.then(() => transcribeChunk(sessionId, chunk))
    })
  }

  function transcriptLanguage(state: SessionState): string {
    const configured = getSettings().language
    return (
      mainLanguage(state.languageSamples) ??
      (configured === 'auto' ? UNDETERMINED_LANGUAGE : configured)
    )
  }

  /** Polishes and saves what a finished session heard; null if it was discarded meanwhile. */
  async function saveTranscript(
    sessionId: string,
    state: SessionState,
    durationMs: number
  ): Promise<SessionResult> {
    const segments = byStartTime(state.segments)
    const language = transcriptLanguage(state)
    const createdAt = now()

    emit({ type: 'stage', sessionId, stage: 'polishing' })
    const settings = getSettings()
    const refinement = await refineTranscript(
      settings.polishEnabled ? getPolisher() : null,
      { kind: state.kind, segments, language, style: settings.polishStyle },
      logError
    )
    if (!sessions.has(sessionId)) {
      return { transcript: null, polishError: null, failedChunks: state.failedChunks }
    }

    const rawText =
      state.kind === 'meeting' ? formatDialogue(segments) : paragraphsFromPauses(segments)
    const fallbackTitle =
      state.kind === 'meeting'
        ? meetingFallbackTitle(createdAt)
        : deriveTitle(refinement.polishedText ?? rawText)

    const draft: NewTranscript = {
      kind: state.kind,
      title: refinement.title ?? fallbackTitle,
      rawText,
      polishedText: refinement.polishedText,
      notes: refinement.notes,
      segments,
      language,
      durationMs
    }

    emit({ type: 'stage', sessionId, stage: 'saving' })
    const transcript = transcripts.create(draft)

    return { transcript, polishError: refinement.polishError, failedChunks: state.failedChunks }
  }

  async function finish(sessionId: string, options: FinishOptions): Promise<SessionResult> {
    const opened = requireSession(sessionId)
    if (opened.isFinishing) throw new Error(`Session ${sessionId} is already finishing`)
    sessions.set(sessionId, { ...opened, isFinishing: true })

    try {
      emit({ type: 'stage', sessionId, stage: 'transcribing' })
      await opened.queue
      const state = requireSession(sessionId)

      const everyChunkFailed = state.chunkCount > 0 && state.failedChunks === state.chunkCount
      if (everyChunkFailed) {
        throw state.firstFailure instanceof Error
          ? state.firstFailure
          : new Error('Speech recognition failed')
      }
      if (state.segments.length === 0) {
        return { transcript: null, polishError: null, failedChunks: state.failedChunks }
      }
      return await saveTranscript(sessionId, state, options.durationMs)
    } finally {
      sessions.delete(sessionId)
    }
  }

  function cancel(sessionId: string): void {
    sessions.delete(sessionId)
  }

  function cancelAll(): void {
    sessions.clear()
  }

  return { start, pushAudio, finish, cancel, cancelAll }
}
