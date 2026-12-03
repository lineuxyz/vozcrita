import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'
import type { PolishModelId } from '@shared/settings'
import { ModelError, type LanguageModel, type ModelRequest } from './language-model'

/**
 * Lets the API retry on a substitute model when the requested one declines a
 * request for policy reasons, so an unusual dictation still comes back polished.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

/** Streaming has no HTTP timeout pressure, so a long dictation is never cut short. */
const TEXT_MAX_TOKENS = 64_000
/** Meeting notes are short and requested without streaming. */
const OBJECT_MAX_TOKENS = 16_000

/** 500 and above (529 is "overloaded") are the service's trouble, not the request's. */
const FIRST_SERVER_ERROR_STATUS = 500

export interface AnthropicModelOptions {
  readonly apiKey: string
  readonly model: PolishModelId
}

export function toModelError(error: unknown): ModelError {
  if (error instanceof ModelError) return error
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new ModelError('invalid-key', 'The API key was rejected', { cause: error })
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ModelError('rate-limited', 'The API rate limit was reached', { cause: error })
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ModelError('network', 'Could not reach the API', { cause: error })
  }
  if (error instanceof Anthropic.APIError && (error.status ?? 0) >= FIRST_SERVER_ERROR_STATUS) {
    return new ModelError('unavailable', `The API is failing or overloaded (${error.status})`, {
      cause: error
    })
  }
  if (error instanceof Anthropic.APIError) {
    return new ModelError('unknown', `API error ${error.status}: ${error.message}`, {
      cause: error
    })
  }
  const message = error instanceof Error ? error.message : 'Unexpected error'
  return new ModelError('unknown', message, { cause: error })
}

const COMPLETED_STOP_REASONS: ReadonlySet<string> = new Set(['end_turn', 'stop_sequence'])
const TOO_LONG_STOP_REASONS: ReadonlySet<string> = new Set([
  'max_tokens',
  'model_context_window_exceeded'
])

/**
 * Only an answer the model finished is used. Anything else, including a stop
 * reason this code has never heard of, is a failure: half a text must not be
 * saved as if it were the whole.
 */
export function assertCompleted(stopReason: string | null): void {
  const reason = stopReason ?? 'no stop reason'
  if (COMPLETED_STOP_REASONS.has(reason)) return
  if (reason === 'refusal') {
    throw new ModelError('refused', 'The model declined to process this content')
  }
  if (TOO_LONG_STOP_REASONS.has(reason)) {
    throw new ModelError('truncated', 'The response was cut off before it finished')
  }
  throw new ModelError('unknown', `The response ended without finishing (${reason})`)
}

export function createAnthropicModel(options: AnthropicModelOptions): LanguageModel {
  const client = new Anthropic({ apiKey: options.apiKey })

  async function generateText(request: ModelRequest): Promise<string> {
    try {
      const message = await client.beta.messages
        .stream({
          model: options.model,
          max_tokens: TEXT_MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort: request.effort },
          system: request.system,
          messages: [{ role: 'user', content: request.user }]
        })
        .finalMessage()

      assertCompleted(message.stop_reason)

      return message.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('')
    } catch (error: unknown) {
      throw toModelError(error)
    }
  }

  async function generateObject<T>(request: ModelRequest, schema: z.ZodType<T>): Promise<T> {
    try {
      const message = await client.beta.messages.parse({
        model: options.model,
        max_tokens: OBJECT_MAX_TOKENS,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: request.effort, format: betaZodOutputFormat(schema) },
        system: request.system,
        messages: [{ role: 'user', content: request.user }]
      })

      assertCompleted(message.stop_reason)

      if (message.parsed_output === null) {
        throw new ModelError('unknown', 'The model returned notes in an unexpected format')
      }
      return message.parsed_output
    } catch (error: unknown) {
      throw toModelError(error)
    }
  }

  return { generateText, generateObject }
}
