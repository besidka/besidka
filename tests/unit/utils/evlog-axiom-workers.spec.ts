import type { WideEvent } from 'evlog'
import { createAxiomDrain } from 'evlog/axiom'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Answers like the Workers runtime, which knows only two `redirect` values and
 * throws on any other before the request leaves. Node accepts `error`, so a
 * plain stub would hide a drain that sends nothing in production.
 */
function stubWorkersFetch() {
  const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.redirect && !['follow', 'manual'].includes(init.redirect)) {
      throw new TypeError(`Invalid redirect value: ${init.redirect}`)
    }

    return new Response('{"ingested":1,"failed":0}', { status: 200 })
  })

  vi.stubGlobal('fetch', fetchSpy)

  return fetchSpy
}

describe('evlog Axiom drain in the Workers runtime', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('delivers an event with a request that Workers accept', async () => {
    const fetchSpy = stubWorkersFetch()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const event = {
      timestamp: '2026-12-24T10:00:00.000Z',
      level: 'info',
      service: 'besidka',
      environment: 'test',
    } as WideEvent

    await createAxiomDrain({
      apiKey: 'dummy',
      dataset: 'dummy-dataset',
      retries: 0,
    })({ event })

    expect(errorSpy).not.toHaveBeenCalled()
    expect(fetchSpy).toHaveBeenCalledOnce()
    expect(fetchSpy.mock.calls[0]?.[0]).toContain('/dummy-dataset/ingest')
    await expect(fetchSpy.mock.results[0]?.value).resolves.toMatchObject({
      status: 200,
    })
  })
})
