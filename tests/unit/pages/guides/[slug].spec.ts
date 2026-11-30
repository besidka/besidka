import {
  mockComponent,
  mockNuxtImport,
  mountSuspended,
} from '@nuxt/test-utils/runtime'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GuidePage from '../../../../app/pages/guides/[slug].vue'
import { withRouteDefaults } from '../../../setup/helpers/mock-route'

const mocks = vi.hoisted(() => ({
  guide: null as Record<string, unknown> | null,
  queryCollection: vi.fn(),
  path: vi.fn(),
  scrollIntoView: vi.fn(),
}))

mockNuxtImport('queryCollection', () => mocks.queryCollection)

mockComponent('LandingVideoPlayer', () => {
  return {
    name: 'LandingVideoPlayer',
    props: [
      'src',
      'poster',
      'caption',
      'captions',
      'qualities',
      'markers',
      'guideProvider',
      'startAt',
    ],
    template: '<div data-testid="video-player" />',
  }
})

const mockRoute = reactive<{
  query: Record<string, unknown>
  params: Record<string, unknown>
  path: string
}>({
  query: {},
  params: { slug: 'gemini-api-key' },
  path: '/guides/gemini-api-key',
})

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults(mockRoute)
})

const GUIDE = {
  path: '/guides/gemini-api-key',
  title: 'How to get a Gemini API key',
  provider: 'google',
  description: 'Create a free Gemini API key in Google AI Studio.',
  updatedAt: '2026-10-20',
  checkedAt: '2026-10-19',
  keyUrl: 'https://aistudio.google.com/app/apikey',
  requirements: {
    card: false,
    minimumTopUp: '$5',
    freeTier: 'Generous free quota',
    sources: [
      { label: 'Pricing page', url: 'https://ai.google.dev/pricing' },
    ],
  },
}

function mountPage(options: { showClientOnlyFallback?: boolean } = {}) {
  return mountSuspended(GuidePage, {
    global: {
      stubs: {
        ...(options.showClientOnlyFallback
          ? { ClientOnly: { template: '<slot name="fallback" />' } }
          : {}),
        ContentRenderer: { template: '<div data-testid="body" />' },
        LandingFaqAccordion: {
          props: ['items', 'groupName'],
          template: `<div :data-group="groupName">
            <p v-for="item in items" :key="item.question">
              {{ item.question }}
            </p>
          </div>`,
        },
        NuxtLink: {
          props: ['to'],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  })
}

describe('key guide page', () => {
  beforeEach(() => {
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    clearNuxtData()
    mockRoute.params = { slug: 'gemini-api-key' }
    mockRoute.path = '/guides/gemini-api-key'
    mockRoute.query = {}
    mocks.scrollIntoView.mockReset()
    Element.prototype.scrollIntoView = mocks.scrollIntoView
    mocks.guide = { ...GUIDE }
    mocks.path.mockReset()
    mocks.queryCollection.mockReset()
    mocks.queryCollection.mockImplementation(() => {
      return {
        path: (path: string) => {
          mocks.path(path)

          return { first: async () => mocks.guide }
        },
      }
    })
  })

  it('queries the keyGuides collection by the public path', async () => {
    await mountPage()

    expect(mocks.queryCollection).toHaveBeenCalledWith('keyGuides')
    expect(mocks.path).toHaveBeenCalledWith('/guides/gemini-api-key')
  })

  it('renders the title as the only h1 and the facts box', async () => {
    const wrapper = await mountPage()

    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe('How to get a Gemini API key')
    expect(wrapper.get('[data-testid="key-guide-fact-card"]').text())
      .toBe('Not required')
    expect(wrapper.get('[data-testid="key-guide-fact-top-up"]').text())
      .toBe('$5')
    expect(wrapper.get('[data-testid="key-guide-fact-free-tier"]').text())
      .toBe('Generous free quota')
    expect(wrapper.get('[data-testid="key-guide-facts"]').text())
      .toContain('Pricing page')
  })

  it('omits optional facts that are not set', async () => {
    mocks.guide = {
      ...GUIDE,
      requirements: { card: true, sources: [] },
    }

    const wrapper = await mountPage()

    expect(wrapper.get('[data-testid="key-guide-fact-card"]').text())
      .toBe('Required')
    expect(wrapper.find('[data-testid="key-guide-fact-top-up"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="key-guide-fact-free-tier"]').exists())
      .toBe(false)
  })

  it('shows the card note instead of Required / Not required', async () => {
    mocks.guide = {
      ...GUIDE,
      requirements: {
        ...GUIDE.requirements,
        card: false,
        cardNote: 'Only to buy credits.',
      },
    }

    const wrapper = await mountPage()

    expect(wrapper.get('[data-testid="key-guide-fact-card"]').text())
      .toBe('Only to buy credits.')
  })

  it('links the official key page in a new tab with noopener', async () => {
    const wrapper = await mountPage()
    const link = wrapper.get('[data-testid="key-guide-key-link"]')

    expect(link.attributes('href')).toBe(GUIDE.keyUrl)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
  })

  describe('faq', () => {
    const FAQ = [
      { question: 'Why does my key not work?', answer: 'Create a new one.' },
      { question: 'What are the limits?', answer: 'Per project.' },
    ]

    it('renders the questions in a slug-scoped accordion', async () => {
      mocks.guide = { ...GUIDE, faq: FAQ }

      const wrapper = await mountPage()
      const section = wrapper.get('[data-testid="key-guide-faq"]')

      expect(section.attributes('aria-labelledby'))
        .toBe('key-guide-faq-heading')
      expect(section.get('h2').text()).toBe('Common questions')
      expect(section.text()).toContain('Why does my key not work?')
      expect(section.text()).toContain('What are the limits?')
      expect(section.get('[data-group]').attributes('data-group'))
        .toBe('key-guide-faq-gemini-api-key')
    })

    it('sits after the key link and before the CTA', async () => {
      mocks.guide = { ...GUIDE, faq: FAQ }

      const wrapper = await mountPage()
      const keyLink = wrapper.get('[data-testid="key-guide-key-link"]')
        .element
      const faq = wrapper.get('[data-testid="key-guide-faq"]').element
      const cta = wrapper.get('[data-testid="key-guide-cta"]').element

      expect(
        keyLink.compareDocumentPosition(faq)
        & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        faq.compareDocumentPosition(cta)
        & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it.each([
      ['missing', undefined],
      ['empty', []],
    ])('is absent when faq is %s', async (_label, faq) => {
      mocks.guide = { ...GUIDE, faq }

      const wrapper = await mountPage()

      expect(wrapper.find('[data-testid="key-guide-faq"]').exists())
        .toBe(false)
    })
  })

  it('renders non-https links as plain text instead of anchors', async () => {
    mocks.guide = {
      ...GUIDE,
      keyUrl: 'javascript:alert(1)',
      requirements: {
        ...GUIDE.requirements,
        sources: [
          { label: 'Pricing page', url: 'https://ai.google.dev/pricing' },
          { label: 'Unsafe page', url: 'http://example.com/pricing' },
        ],
      },
    }

    const wrapper = await mountPage()
    const facts = wrapper.get('[data-testid="key-guide-facts"]')

    expect(facts.findAll('a')).toHaveLength(1)
    expect(facts.text()).toContain('Unsafe page')
    expect(wrapper.find('[data-testid="key-guide-key-link"]').exists())
      .toBe(false)
    expect(wrapper.html()).not.toContain('javascript:')
  })

  it('deep-links the signup CTA to the provider key card', async () => {
    const wrapper = await mountPage()
    const href = wrapper
      .get('[data-testid="key-guide-signup-link"]')
      .attributes('href')!
    const parsedHref = new URL(href, 'http://localhost')

    expect(parsedHref.pathname).toBe('/signup')
    expect(parsedHref.searchParams.get('next'))
      .toBe('/profile/keys?provider=google')
    expect(wrapper.get('[data-testid="key-guide-byok-link"]')
      .attributes('href')).toBe('/byok')
  })

  it('does not deep-link an unknown provider', async () => {
    mocks.guide = { ...GUIDE, provider: 'not-a-provider' }

    const wrapper = await mountPage()
    const href = wrapper
      .get('[data-testid="key-guide-signup-link"]')
      .attributes('href')!
    const parsedHref = new URL(href, 'http://localhost')

    expect(parsedHref.searchParams.get('next')).toBe('/profile/keys')
  })

  it('keeps the key CTA copy for a provider guide', async () => {
    const wrapper = await mountPage()
    const cta = wrapper.get('[data-testid="key-guide-cta"]')

    expect(cta.get('h2').text()).toBe('Got your key? Use it in Besidka')
    expect(wrapper.get('[data-testid="key-guide-signup-link"]').text())
      .toBe('Add your key to Besidka')
  })

  describe('a guide-only subject', () => {
    beforeEach(() => {
      mockRoute.params = { slug: 'google-oauth-client' }
      mockRoute.path = '/guides/google-oauth-client'
      mocks.guide = {
        ...GUIDE,
        path: '/guides/google-oauth-client',
        title: 'How to create your own Google client for Besidka',
        provider: 'google-oauth-client',
        keyUrl: 'https://console.cloud.google.com/auth/clients',
        keyUrlLabel: 'Open the Google Cloud Clients page',
      }
    })

    it('deep-links the CTA to the Google tab with its own copy', async () => {
      const wrapper = await mountPage()
      const link = wrapper.get('[data-testid="key-guide-signup-link"]')
      const parsedHref = new URL(link.attributes('href')!, 'http://localhost')

      expect(link.text()).toBe('Open the Google tab')
      expect(parsedHref.pathname).toBe('/signup')
      expect(parsedHref.searchParams.get('next'))
        .toBe('/profile/keys?tab=google')
      expect(wrapper.get('[data-testid="key-guide-cta"] h2').text())
        .toBe('Got your client? Connect it in Besidka')
    })

    it('keeps the key button, facts and BYOK link', async () => {
      const wrapper = await mountPage()

      expect(wrapper.get('[data-testid="key-guide-key-link"]').text())
        .toContain('Open the Google Cloud Clients page')
      expect(wrapper.get('[data-testid="key-guide-key-link"]')
        .attributes('href'))
        .toBe('https://console.cloud.google.com/auth/clients')
      expect(wrapper.find('[data-testid="key-guide-facts"]').exists())
        .toBe(true)
      expect(wrapper.get('[data-testid="key-guide-byok-link"]')
        .attributes('href')).toBe('/byok')
    })
  })

  it('renders no video block without video frontmatter', async () => {
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="key-guide-video"]').exists())
      .toBe(false)
  })

  it('renders the video block when video frontmatter exists', async () => {
    mocks.guide = {
      ...GUIDE,
      video: {
        src: '/videos/key.mp4',
        poster: '/videos/key.webp',
        duration: 'PT1M12S',
        uploadDate: '2026-10-20',
        captions: [],
      },
    }

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="key-guide-video"]').exists())
      .toBe(true)
  })

  it('shows the poster as the placeholder before the player mounts',
    async () => {
      mocks.guide = {
        ...GUIDE,
        video: {
          src: '/videos/key.mp4',
          poster: '/videos/key.webp',
          duration: 'PT1M12S',
          uploadDate: '2026-10-20',
          captions: [],
        },
      }

      const wrapper = await mountPage({ showClientOnlyFallback: true })
      const video = wrapper.get('[data-testid="key-guide-video"]')

      expect(video.get('img').attributes('src')).toBe('/videos/key.webp')
      expect(video.get('img').attributes('alt')).toBe('')
      expect(video.find('.skeleton').exists()).toBe(false)
    })

  it('keeps the skeleton placeholder when the video has no poster',
    async () => {
      mocks.guide = {
        ...GUIDE,
        video: {
          src: '/videos/key.mp4',
          duration: 'PT1M12S',
          uploadDate: '2026-10-20',
          captions: [],
        },
      }

      const wrapper = await mountPage({ showClientOnlyFallback: true })
      const video = wrapper.get('[data-testid="key-guide-video"]')

      expect(video.find('img').exists()).toBe(false)
      expect(video.find('.skeleton').exists()).toBe(true)
    })

  it('passes the quality renditions to the video player', async () => {
    const qualities = [
      { src: '/videos/key-guide-google-1080.mp4', size: 1080 },
      { src: '/videos/key-guide-google.mp4?v=2', size: 720 },
      { src: '/videos/key-guide-google-360.mp4', size: 360 },
    ]

    mocks.guide = {
      ...GUIDE,
      video: {
        src: '/videos/key-guide-google.mp4?v=2',
        poster: '/videos/key.webp',
        duration: 'PT1M12S',
        uploadDate: '2026-10-20',
        qualities,
        captions: [],
        markers: [],
      },
    }

    const wrapper = await mountPage()

    expect(
      wrapper.findComponent({ name: 'LandingVideoPlayer' })
        .props('qualities'),
    ).toEqual(qualities)
  })

  it('passes no renditions when the guide has none', async () => {
    mocks.guide = {
      ...GUIDE,
      video: {
        src: '/videos/key.mp4',
        poster: '/videos/key.webp',
        duration: 'PT1M12S',
        uploadDate: '2026-10-20',
        captions: [],
        markers: [],
      },
    }

    const wrapper = await mountPage()

    expect(
      wrapper.findComponent({ name: 'LandingVideoPlayer' })
        .props('qualities'),
    ).toEqual([])
  })

  it('passes the chapter markers to the video player', async () => {
    const markers = [{ time: '0:00', label: 'Start' }]

    mocks.guide = {
      ...GUIDE,
      video: {
        src: '/videos/key.mp4',
        poster: '/videos/key.webp',
        duration: 'PT1M12S',
        uploadDate: '2026-10-20',
        captions: [],
        markers,
      },
    }

    const wrapper = await mountPage()

    expect(
      wrapper.findComponent({ name: 'LandingVideoPlayer' }).props('markers'),
    ).toEqual(markers)
  })

  it('tells the video player which provider the guide belongs to',
    async () => {
      mocks.guide = {
        ...GUIDE,
        video: {
          src: '/videos/key.mp4',
          poster: '/videos/key.webp',
          duration: 'PT1M12S',
          uploadDate: '2026-10-20',
          captions: [],
          markers: [],
        },
      }

      const wrapper = await mountPage()

      expect(
        wrapper.findComponent({ name: 'LandingVideoPlayer' })
          .props('guideProvider'),
      ).toBe('google')
    })

  describe('?t= start offset', () => {
    function guideWithVideo() {
      mocks.guide = {
        ...GUIDE,
        video: {
          src: '/videos/key.mp4',
          poster: '/videos/key.webp',
          duration: 'PT1M12S',
          uploadDate: '2026-10-20',
          captions: [],
          markers: [],
        },
      }
    }

    async function startAtFor(query: Record<string, unknown>) {
      guideWithVideo()
      mockRoute.query = query

      const wrapper = await mountPage()

      return wrapper
        .findComponent({ name: 'LandingVideoPlayer' })
        .props('startAt')
    }

    it.each([
      ['0', 0],
      ['7', 7],
      ['71', 71],
    ])('starts the player at t=%s', async (value, expected) => {
      expect(await startAtFor({ t: value })).toBe(expected)
    })

    it.each([
      '72',
      '999',
      '-1',
      '7.5',
      'abc',
      '',
      '1e1',
    ])('ignores the invalid t=%j', async (value) => {
      expect(await startAtFor({ t: value })).toBeUndefined()
    })

    it('ignores a repeated t parameter', async () => {
      expect(await startAtFor({ t: ['7', '8'] })).toBeUndefined()
    })

    it('does not set startAt without a t parameter', async () => {
      expect(await startAtFor({})).toBeUndefined()
    })

    it('scrolls the video into view for a valid t', async () => {
      guideWithVideo()
      mockRoute.query = { t: '7' }

      await mountPage()
      await nextTick()

      expect(mocks.scrollIntoView).toHaveBeenCalledTimes(1)
    })

    it.each([{}, { t: '999' }, { t: 'abc' }])(
      'does not scroll for the query %j',
      async (query) => {
        guideWithVideo()
        mockRoute.query = query

        await mountPage()
        await nextTick()

        expect(mocks.scrollIntoView).not.toHaveBeenCalled()
      },
    )

    it('does not scroll or seek when the guide has no video', async () => {
      mockRoute.query = { t: '7' }

      const wrapper = await mountPage()
      await nextTick()

      expect(wrapper.find('[data-testid="key-guide-video"]').exists())
        .toBe(false)
      expect(mocks.scrollIntoView).not.toHaveBeenCalled()
    })
  })

  it('throws a 404 when the guide does not exist', async () => {
    mocks.guide = null

    await mountPage().catch(() => undefined)

    expect(useError().value).toMatchObject({ statusCode: 404 })

    await clearError()
  })
})
