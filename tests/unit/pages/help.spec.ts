import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import HelpPage from '../../../app/pages/help.vue'

const mocks = vi.hoisted(() => ({
  helpDocuments: [] as Array<Record<string, unknown>>,
  keyGuides: [] as Array<Record<string, unknown>>,
  queryCollection: vi.fn(),
}))

const loggedIn = ref<boolean>(true)
const feedbackActive = ref<boolean>(false)

mockNuxtImport('queryCollection', () => mocks.queryCollection)

mockNuxtImport('useAuth', () => {
  return () => ({ loggedIn, user: ref(null) })
})

mockNuxtImport('useFeature', () => {
  return () => computed(() => {
    return {
      enabled: feedbackActive.value,
      active: feedbackActive.value,
      variant: null,
    }
  })
})

function createQuery(collection: string) {
  const query = {
    select: () => query,
    order: () => query,
    all: async () => {
      return collection === 'help' ? mocks.helpDocuments : mocks.keyGuides
    },
  }

  return query
}

function mountPage() {
  return mountSuspended(HelpPage, {
    global: {
      stubs: {
        ContentRenderer: {
          props: ['value'],
          template: '<div :data-body="value.title" />',
        },
        FeedbackForm: {
          props: ['variant', 'channel'],
          template: '<form data-testid="feedback-form-stub" '
            + ':data-variant="variant" :data-channel="channel" />',
        },
        ClientOnly: { template: '<div><slot /></div>' },
        NuxtLink: {
          props: ['to'],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  })
}

describe('help page', () => {
  beforeEach(() => {
    mocks.helpDocuments = [
      {
        stem: 'help/artifacts',
        title: 'Artifacts',
        description: 'Build small apps in a chat.',
        updatedAt: '2026-11-30',
      },
      {
        stem: 'help/run-code',
        title: 'Run code',
        description: 'Run code in your provider sandbox.',
        updatedAt: '2026-11-29',
      },
    ]
    mocks.keyGuides = [
      { path: '/guides/gemini-api-key', title: 'Gemini API key' },
    ]
    loggedIn.value = true
    feedbackActive.value = false
    mocks.queryCollection.mockReset()
    mocks.queryCollection.mockImplementation(createQuery)
  })

  it('renders one anchored section per help file, in query order',
    async () => {
      const wrapper = await mountPage()
      const sections = wrapper.findAll('section[id]')

      expect(sections.map(section => section.attributes('id'))).toEqual([
        'artifacts',
        'run-code',
        'more-help',
      ])
      expect(wrapper.get('#run-code h2').text()).toBe('Run code')
      expect(wrapper.get('#artifacts [data-body]').attributes('data-body'))
        .toBe('Artifacts')
      expect(wrapper.get('#artifacts time').text()).toBe('30 November 2026')
      expect(wrapper.get('#run-code').attributes('aria-labelledby'))
        .toBe('run-code-title')

      wrapper.unmount()
    })

  it('links every section from the table of contents', async () => {
    const wrapper = await mountPage()
    const hrefs = wrapper
      .findAll('[data-testid="help-contents"] a')
      .map(link => link.attributes('href'))

    expect(hrefs).toEqual(['#artifacts', '#run-code', '#more-help'])

    wrapper.unmount()
  })

  it('links the legal pages and the key guides', async () => {
    const wrapper = await mountPage()
    const moreHrefs = wrapper
      .findAll('[data-testid="help-more-links"] a')
      .map(link => link.attributes('href'))

    expect(moreHrefs).toEqual([
      '/byok',
      '/memory',
      '/privacy-policy',
      '/terms-of-use',
      '/cookie-policy',
    ])
    expect(
      wrapper.get('[data-testid="help-key-guides"] a').attributes('href'),
    ).toBe('/guides/gemini-api-key')

    wrapper.unmount()
  })

  it('omits the key guide list when the collection is empty', async () => {
    mocks.keyGuides = []

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="help-key-guides"]').exists())
      .toBe(false)

    wrapper.unmount()
  })

  it('shows the feedback section before More help with the flag', async () => {
    feedbackActive.value = true

    const wrapper = await mountPage()
    const section = wrapper.get('[data-testid="help-feedback"]')
    const form = section.get('[data-testid="feedback-form-stub"]')

    expect(section.attributes('id')).toBe('feedback')
    expect(form.attributes('data-variant')).toBe('page')
    expect(form.attributes('data-channel')).toBe('help')
    expect(wrapper.get('[data-testid="help-contents"] a[href="#feedback"]')
      .text()).toBe('Feedback')

    const sectionIds = wrapper.findAll('section').map((element) => {
      return element.attributes('id')
    })

    expect(sectionIds.indexOf('feedback'))
      .toBe(sectionIds.indexOf('more-help') - 1)
  })

  it('hides the feedback section from guests and while the flag is closed',
    async () => {
      const closed = await mountPage()

      expect(closed.find('[data-testid="help-feedback"]').exists()).toBe(false)
      expect(closed.find('a[href="#feedback"]').exists()).toBe(false)

      feedbackActive.value = true
      loggedIn.value = false

      const guest = await mountPage()

      expect(guest.find('[data-testid="help-feedback"]').exists()).toBe(false)
    })
})
