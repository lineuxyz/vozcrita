// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { useLoad } from './useLoad'

describe('useLoad', () => {
  afterEach(cleanup)

  test('is loading until the read answers, then holds the value', async () => {
    const read = vi.fn(() => Promise.resolve('value'))
    const { result } = renderHook(() => useLoad(read))
    expect(result.current.load).toEqual({ status: 'loading' })

    await waitFor(() => expect(result.current.load).toEqual({ status: 'ready', value: 'value' }))
  })

  test('reports a read that failed instead of loading forever', async () => {
    const read = vi.fn(() => Promise.reject(new Error('no answer')))
    const { result } = renderHook(() => useLoad(read))

    await waitFor(() => expect(result.current.load).toEqual({ status: 'failed' }))
  })

  test('reads again when asked to retry after a failure', async () => {
    const read = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('no answer'))
      .mockResolvedValueOnce('value')
    const { result } = renderHook(() => useLoad(read))
    await waitFor(() => expect(result.current.load.status).toBe('failed'))

    act(() => result.current.retry())

    await waitFor(() => expect(result.current.load).toEqual({ status: 'ready', value: 'value' }))
    expect(read).toHaveBeenCalledTimes(2)
  })

  test('takes a newer value from the caller, as after saving a change', async () => {
    const read = vi.fn(() => Promise.resolve('old'))
    const { result } = renderHook(() => useLoad(read))
    await waitFor(() => expect(result.current.load.status).toBe('ready'))

    act(() => result.current.set('new'))

    expect(result.current.load).toEqual({ status: 'ready', value: 'new' })
  })
})
