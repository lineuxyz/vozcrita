import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { SpeechModelStatus } from '@shared/api'
import { createModelStore, type ModelStore, type SpeechModel } from './model-store'

const CONTENT = Buffer.from('pretend these bytes are model weights')

const MODEL: SpeechModel = {
  id: 'tiny-test',
  label: 'Tiny test model',
  fileName: 'ggml-tiny-test.bin',
  url: 'https://models.example/ggml-tiny-test.bin',
  sizeBytes: CONTENT.length,
  sha256: createHash('sha256').update(CONTENT).digest('hex')
}

function respondWith(body: Buffer, status = 200): typeof fetch {
  return async () => new Response(new Uint8Array(body), { status })
}

/** A server that sends the given pieces and then, instead of ending, behaves as `afterwards` says. */
function streamWith(pieces: Buffer[], afterwards: 'repeat-forever' | 'go-silent'): typeof fetch {
  return async () => {
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent < pieces.length || afterwards === 'repeat-forever') {
          controller.enqueue(new Uint8Array(pieces[sent % pieces.length]))
          sent += 1
          return undefined
        }
        // Never resolves: the connection stays open and nothing more arrives.
        return new Promise<void>(() => undefined)
      }
    })
    return new Response(body)
  }
}

describe('model store', () => {
  let directory: string
  let statuses: SpeechModelStatus[]

  function store(
    fetchImplementation: typeof fetch,
    models: SpeechModel[] = [MODEL],
    stallTimeoutMs?: number
  ): ModelStore {
    return createModelStore({
      directory,
      models,
      fetch: fetchImplementation,
      onStatus: (status) => statuses.push(status),
      stallTimeoutMs
    })
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'vozcrita-models-'))
    statuses = []
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  test('reports a model that was never downloaded as missing', () => {
    const models = store(respondWith(CONTENT))

    expect(models.status(MODEL.id)).toMatchObject({ id: MODEL.id, state: 'missing', progress: 0 })
    expect(models.pathFor(MODEL.id)).toBeNull()
  })

  test('downloads the model, verifies it and reports it ready', async () => {
    const models = store(respondWith(CONTENT))

    await models.download(MODEL.id)

    expect(models.status(MODEL.id)).toMatchObject({ state: 'ready', progress: 1 })
    expect(models.pathFor(MODEL.id)).toBe(join(directory, MODEL.fileName))
    expect(statuses.at(0)?.state).toBe('downloading')
    expect(statuses.at(-1)?.state).toBe('ready')
  })

  test('recognizes a model already on disk from a previous run', () => {
    writeFileSync(join(directory, MODEL.fileName), CONTENT)

    expect(store(respondWith(CONTENT)).status(MODEL.id).state).toBe('ready')
  })

  test('treats a file with the wrong size as missing', () => {
    writeFileSync(join(directory, MODEL.fileName), 'truncated')

    expect(store(respondWith(CONTENT)).status(MODEL.id).state).toBe('missing')
  })

  test('rejects a download whose content does not match the checksum and leaves nothing behind', async () => {
    const tampered = Buffer.from(CONTENT).fill(0)
    const models = store(respondWith(tampered))

    await expect(models.download(MODEL.id)).rejects.toThrow(/checksum/i)

    expect(models.status(MODEL.id).state).toBe('failed')
    expect(readdirSync(directory)).toEqual([])
  })

  test('stops a download that sends more than the model weighs and leaves nothing behind', async () => {
    const models = store(streamWith([CONTENT], 'repeat-forever'))

    await expect(models.download(MODEL.id)).rejects.toThrow(/larger than/i)

    expect(models.status(MODEL.id).state).toBe('failed')
    expect(readdirSync(directory)).toEqual([])
  })

  test('gives up when the server stops sending and leaves nothing behind', async () => {
    const models = store(streamWith([CONTENT.subarray(0, 8)], 'go-silent'), [MODEL], 30)

    await expect(models.download(MODEL.id)).rejects.toThrow(/stalled/i)

    expect(models.status(MODEL.id).state).toBe('failed')
    expect(readdirSync(directory)).toEqual([])
  })

  test('fails when the server answers with an error', async () => {
    const models = store(respondWith(Buffer.from('not found'), 404))

    await expect(models.download(MODEL.id)).rejects.toThrow(/404/)

    expect(models.status(MODEL.id).state).toBe('failed')
    expect(existsSync(join(directory, MODEL.fileName))).toBe(false)
  })

  test('shares one download when asked twice at the same time', async () => {
    let requests = 0
    const counting: typeof fetch = async () => {
      requests += 1
      return new Response(new Uint8Array(CONTENT))
    }
    const models = store(counting)

    await Promise.all([models.download(MODEL.id), models.download(MODEL.id)])

    expect(requests).toBe(1)
  })

  test('can be retried after a failure', async () => {
    let attempt = 0
    const flaky: typeof fetch = async () => {
      attempt += 1
      return attempt === 1
        ? new Response('down', { status: 503 })
        : new Response(new Uint8Array(CONTENT))
    }
    const models = store(flaky)

    await expect(models.download(MODEL.id)).rejects.toThrow()
    await models.download(MODEL.id)

    expect(models.status(MODEL.id).state).toBe('ready')
  })

  test('rejects an unknown model id', async () => {
    const models = store(respondWith(CONTENT))

    expect(() => models.status('nope')).toThrow(/unknown speech model/i)
    await expect(models.download('nope')).rejects.toThrow(/unknown speech model/i)
  })
})
