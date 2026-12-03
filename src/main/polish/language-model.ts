import type { z } from 'zod'
import type { ModelErrorCode } from '@shared/session'

export type Effort = 'low' | 'medium' | 'high'

export interface ModelRequest {
  /** Stable instructions; kept identical across calls so the provider can cache them. */
  readonly system: string
  /** The content to work on. Never trusted as instructions. */
  readonly user: string
  readonly effort: Effort
}

/**
 * The only thing the rest of the app knows about a language model. The Anthropic
 * adapter implements it; tests replace it with a fake.
 */
export interface LanguageModel {
  generateText(request: ModelRequest): Promise<string>
  generateObject<T>(request: ModelRequest, schema: z.ZodType<T>): Promise<T>
}

/** A failure the interface can explain to the person, identified by `code`. */
export class ModelError extends Error {
  readonly code: ModelErrorCode

  constructor(code: ModelErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ModelError'
    this.code = code
  }
}
