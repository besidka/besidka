import { beforeEach, describe, expect, it, vi } from 'vitest'

const CHAT_SLUG = '01HZXAAAAAAAAAAAAAAAAAAAAA'
const PREVIEW = 'https://pr-1015-besidka.chernenko.workers.dev'

vi.mock('~~/server/utils/chats/share', () => {
  return {
    chatUsedConnector: async () => false,
    enumerateChatFileIds: async () => [],
    getActiveShareForChat: async () => {
      return { id: 'share-1', slug: 'share-slug', expiresAt: null }
    },
  }
})

vi.mock('~~/server/utils/logging/request-logger', () => {
  return { useRequestLogger: () => ({ set: vi.fn() }) }
})

vi.mock('~~/server/utils/google/data-guard', () => {
  return {
    isShareVisibleForGoogleData: () => true,
    listChatGoogleItemNames: async () => [],
  }
})

async function readShareUrl(origin: string) {
  const { default: handler } = await import(
    '../../../server/api/v1/chats/[slug]/share/index.get'
  )
  const config = (await import('#app/nuxt')).useRuntimeConfig()

  config.public.baseUrl = 'https://besidka.com'
  config.authAdditionalAllowedHosts = '*-besidka.chernenko.workers.dev'

  const response = await handler({
    params: { slug: CHAT_SLUG },
    context: { cloudflare: { url: new URL(origin) } },
  } as never)

  return (response as { share: { url: string } }).share.url
}

describe('chat share read API', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRouterParams', (event: { params: unknown }) => {
      return event.params
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('useDb', () => ({
      query: {
        chats: {
          findFirst: async () => ({ id: 'chat-1', googleDataAt: null }),
        },
      },
    }))
  })

  it('links to the preview host the request came to', async () => {
    expect(await readShareUrl(PREVIEW)).toBe(`${PREVIEW}/shared/share-slug`)
  })

  it('links to the configured base URL everywhere else', async () => {
    expect(await readShareUrl('https://besidka.com'))
      .toBe('https://besidka.com/shared/share-slug')
    expect(await readShareUrl('https://evil.example.com'))
      .toBe('https://besidka.com/shared/share-slug')
  })
})
