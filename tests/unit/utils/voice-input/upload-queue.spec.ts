import { describe, expect, it, vi } from 'vitest'
import { VoiceInputUploadQueue } from '~/utils/voice-input/upload-queue'
import type { VoiceInputPhraseJob } from '~/utils/voice-input/upload-queue'

function job(sequence: number): VoiceInputPhraseJob {
  return { sequence, wav: new Uint8Array([sequence]) }
}

function deferred<Value>() {
  let resolve: (value: Value) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<Value>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })

  return { promise, resolve, reject }
}

describe('VoiceInputUploadQueue', () => {
  it('uploads one phrase at a time, in order', async () => {
    const calls: number[] = []
    const results: number[] = []
    let active = 0
    let maxActive = 0
    const queue = new VoiceInputUploadQueue<number>({
      upload: async (phrase) => {
        active += 1
        maxActive = Math.max(maxActive, active)
        calls.push(phrase.sequence)
        await Promise.resolve()
        active -= 1

        return phrase.sequence * 10
      },
      onResult: (_phrase, result) => {
        results.push(result)
      },
      onError: vi.fn(),
    })

    queue.enqueue(job(1))
    queue.enqueue(job(2))
    queue.enqueue(job(3))
    await queue.idle()

    expect(calls).toEqual([1, 2, 3])
    expect(results).toEqual([10, 20, 30])
    expect(maxActive).toBe(1)
    expect(queue.isBusy).toBe(false)
  })

  it('refuses a phrase when too many are waiting', () => {
    const pending = deferred<string>()
    const queue = new VoiceInputUploadQueue<string>({
      upload: () => pending.promise,
      onResult: vi.fn(),
      onError: vi.fn(),
      maxWaiting: 2,
    })

    expect(queue.enqueue(job(1))).toBe(true)
    expect(queue.enqueue(job(2))).toBe(true)
    expect(queue.enqueue(job(3))).toBe(true)
    expect(queue.enqueue(job(4))).toBe(false)
    expect(queue.pendingCount).toBe(3)
  })

  it('keeps failed phrases for retry, at most three', async () => {
    const onError = vi.fn()
    let shouldFail = true
    const uploaded: number[] = []
    const queue = new VoiceInputUploadQueue<number>({
      upload: async (phrase) => {
        if (shouldFail) {
          throw new Error('offline')
        }

        uploaded.push(phrase.sequence)

        return phrase.sequence
      },
      onResult: vi.fn(),
      onError,
    })

    for (let sequence = 1; sequence <= 4; sequence += 1) {
      queue.enqueue(job(sequence))
    }

    await queue.idle()

    expect(onError).toHaveBeenCalledTimes(4)
    expect(queue.failed.map(phrase => phrase.sequence)).toEqual([1, 2, 3])

    shouldFail = false
    queue.retryFailed()
    await queue.idle()

    expect(uploaded).toEqual([1, 2, 3])
    expect(queue.failed).toHaveLength(0)
  })

  it('drops failed phrases on request', async () => {
    const queue = new VoiceInputUploadQueue<number>({
      upload: async () => {
        throw new Error('offline')
      },
      onResult: vi.fn(),
      onError: vi.fn(),
    })

    queue.enqueue(job(1))
    await queue.idle()
    queue.dropFailed()

    expect(queue.failed).toHaveLength(0)
  })

  it('aborts the phrase in flight on clear without reporting an error', async () => {
    const onError = vi.fn()
    let seenSignal: AbortSignal | null = null
    const queue = new VoiceInputUploadQueue<number>({
      upload: (_phrase, signal) => {
        seenSignal = signal

        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('aborted'))
          })
        })
      },
      onResult: vi.fn(),
      onError,
    })

    queue.enqueue(job(1))
    queue.enqueue(job(2))
    queue.clear()
    await queue.idle()

    expect((seenSignal as AbortSignal | null)?.aborted).toBe(true)
    expect(onError).not.toHaveBeenCalled()
    expect(queue.pendingCount).toBe(0)
  })

  it('stops waiting after the timeout', async () => {
    vi.useFakeTimers()

    const queue = new VoiceInputUploadQueue<number>({
      upload: () => new Promise(() => {}),
      onResult: vi.fn(),
      onError: vi.fn(),
    })

    queue.enqueue(job(1))

    const idle = queue.idle(1_000)

    await vi.advanceTimersByTimeAsync(1_000)
    await expect(idle).resolves.toBeUndefined()
    expect(queue.isBusy).toBe(true)

    vi.useRealTimers()
  })
})
