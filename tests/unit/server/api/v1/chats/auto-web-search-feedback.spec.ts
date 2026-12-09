import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSkillsRouteEvent } from '../../../../../setup/helpers/skills-route'

const mocks = vi.hoisted(() => ({
  useDb: vi.fn(),
  useUserSession: vi.fn(),
}))

vi.mock('nuxt/server', async () => {
  const { skillsNuxtServerMockFactory } = await import(
    '../../../../../setup/helpers/skills-route'
  )

  return await skillsNuxtServerMockFactory()
})

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    if (flag === 'auto-web-search.feedback') {
      throw Object.assign(new Error('Not found'), { status: 404 })
    }

    return { active: true }
  },
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: vi.fn() }),
}))

const CHAT_SLUG = '01ARZ3NDEKTSV4RRFFQ69G5FAV'

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number }
  }

  throw new Error('Expected a rejection')
}

describe('auto web search feedback routes', () => {
  beforeEach(() => {
    mocks.useDb.mockReset()
    mocks.useUserSession.mockReset()
    vi.stubGlobal('assertNotCrossSiteRequest', () => {})
    vi.stubGlobal('useDb', mocks.useDb)
    vi.stubGlobal('useUserSession', mocks.useUserSession)
  })

  it.each([
    ['index.post', { messageId: 'm1', verdict: 'should-search' }],
    ['index.get', undefined],
  ])('%s answers 404 while the flag is off', async (route, body) => {
    const { default: handler } = await import(
      `~~/server/api/v1/chats/[slug]/auto-web-search-feedback/${route}.ts`
    )
    const event = createSkillsRouteEvent({ body })

    event.params = { slug: CHAT_SLUG }

    const failure = await failureOf(
      (handler as (input: unknown) => Promise<unknown>)(event),
    )

    expect(failure.status).toBe(404)
    expect(mocks.useDb).not.toHaveBeenCalled()
    expect(mocks.useUserSession).not.toHaveBeenCalled()
  })
})
