/**
 * A Worker can wait for only six connections at a time, and models often ask
 * for many searches at once.
 */
export const RESEARCH_MAX_PARALLEL_REQUESTS = 4

export type ResearchLimiter = <Result>(
  task: () => Promise<Result>,
) => Promise<Result>

/** Runs at most `limit` tasks at a time, the others in the order they came. */
export function createResearchLimiter(
  limit: number = RESEARCH_MAX_PARALLEL_REQUESTS,
): ResearchLimiter {
  const waiting: Array<() => void> = []
  let running = 0

  return async (task) => {
    if (running >= limit) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve)
      })
    } else {
      running += 1
    }

    try {
      return await task()
    } finally {
      const next = waiting.shift()

      if (next) {
        next()
      } else {
        running -= 1
      }
    }
  }
}
