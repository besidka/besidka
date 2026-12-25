const KEEP_ALIVE_MS = 15_000

/**
 * A body that sends a space now and then while `run` works, and its result
 * as JSON at the end. Nothing between the two Workers then closes the
 * connection for being idle. When the caller goes away, `run` is aborted, so
 * a step nobody waits for spends no more money.
 */
export function createKeepAliveResponseStream(input: {
  run: (signal: AbortSignal) => Promise<unknown>
  waitUntil?: (promise: Promise<unknown>) => void
  intervalMs?: number
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const abortController = new AbortController()
  let timer: ReturnType<typeof setInterval> | undefined

  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(encoder.encode(' '))

      timer = setInterval(() => {
        controller.enqueue(encoder.encode(' '))
      }, input.intervalMs ?? KEEP_ALIVE_MS)

      const work = input.run(abortController.signal).then((result) => {
        clearInterval(timer)

        if (abortController.signal.aborted) {
          return
        }

        controller.enqueue(encoder.encode(JSON.stringify(result)))
        controller.close()
      }, (exception: unknown) => {
        clearInterval(timer)

        if (!abortController.signal.aborted) {
          controller.error(exception)
        }
      })

      input.waitUntil?.(work)
    },
    cancel: () => {
      clearInterval(timer)
      abortController.abort()
    },
  })
}
