import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as messagesComposable from '../../../../../app/composables/messages'
import { provideOrganizationKeyPlace } from '../../../../../app/composables/key-place'
import { resetKeyGuideTracking } from '../../../../../app/composables/key-guide-analytics'
import ProviderKeyCard
  from '../../../../../app/components/Profile/Keys/ProviderKeyCard.vue'
import UiCountdownButton
  from '../../../../../app/components/ui/CountdownButton.vue'

interface KeySummaryRow {
  provider: string
  hasKey: boolean
}

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  confirm: vi.fn(),
  summaryRows: [] as KeySummaryRow[],
  isGoogleAvailable: true,
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useGoogleToolsAvailability', () => {
  return () => computed(() => mocks.isGoogleAvailable)
})

async function flushPromises() {
  for (let tick = 0; tick < 6; tick += 1) {
    await Promise.resolve()
  }
}

function summaryFor(rows: KeySummaryRow[]) {
  mocks.summaryRows = rows
}

function apiKeyInput(wrapper: any) {
  return wrapper.find('[data-testid="api-key-field"] input')
}

function deleteButton(wrapper: any) {
  return wrapper.findAll('button').find((button: any) => {
    return button.text().includes('Delete')
  })
}

function confirmDelete(wrapper: any) {
  wrapper.findComponent(UiCountdownButton).vm.$emit('confirm')
}

function deleteCalls() {
  return mocks.fetch.mock.calls.filter(([, options]) => {
    return options?.method === 'delete'
  })
}

function dashboardLink(wrapper: any, host: string) {
  return wrapper.findAll('a').find((anchor: any) => {
    const target = anchor.attributes('href') ?? anchor.attributes('to') ?? ''

    return target.includes(host)
  })
}

const guideDoc = {
  provider: 'anthropic',
  keyUrl: 'https://example.com/keys',
  checkedAt: '2026-10-20',
  requirements: { card: false, sources: [] },
}

const guideStubs = {
  ContentRenderer: { template: '<div data-testid="guide-steps" />' },
}

async function mountCard(providerId: string) {
  const wrapper = await mountSuspended(ProviderKeyCard, {
    props: { providerId },
  })

  await flushPromises()

  return wrapper
}

describe('Profile/Keys/ProviderKeyCard', () => {
  beforeEach(() => {
    clearNuxtData()
    resetKeyGuideTracking()
    mocks.fetch.mockReset()
    mocks.confirm.mockReset()
    mocks.confirm.mockResolvedValue({ label: 'Confirm', index: 0 })
    mocks.summaryRows = []
    mocks.isGoogleAvailable = true
    mocks.fetch.mockImplementation((url: string) => {
      if (url === '/api/v1/profiles/keys') {
        return Promise.resolve({ keys: mocks.summaryRows })
      }

      if (url.startsWith('/api/v1/profiles/keys/')) {
        return Promise.resolve({})
      }

      if (url === '/api/v1/events') {
        return Promise.resolve({ ok: true })
      }

      throw new Error(`Unexpected request: ${url}`)
    })
  })

  it('never requests the per-provider key route on mount', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: true }])

    await mountCard('anthropic')

    const providerCalls = mocks.fetch.mock.calls.filter(([url]) => {
      return url === '/api/v1/profiles/keys/anthropic'
    })

    expect(providerCalls).toHaveLength(0)
  })

  it('says on the card of a refused provider that it gets no Google data',
    async () => {
      const note = '[data-testid="key-google-data-note-deepseek"]'
      const deepseek = await mountCard('deepseek')

      expect(deepseek.find(note).text())
        .toContain('DeepSeek may use API inputs for training')

      const anthropic = await mountCard('anthropic')

      expect(anthropic.html()).not.toContain('key-google-data-note')

      mocks.isGoogleAvailable = false

      const withoutGoogle = await mountCard('deepseek')

      expect(withoutGoogle.find(note).exists()).toBe(false)
    })

  it('offers the Gemini paid-tier confirmation on a saved Gemini key only',
    async () => {
      summaryFor([
        { provider: 'google', hasKey: true },
        { provider: 'anthropic', hasKey: true },
      ])

      const gemini = await mountCard('google')

      expect(gemini.find('[data-testid="gemini-paid-tier"]').exists())
        .toBe(true)

      const anthropic = await mountCard('anthropic')

      expect(anthropic.find('[data-testid="gemini-paid-tier"]').exists())
        .toBe(false)

      summaryFor([{ provider: 'google', hasKey: false }])
      clearNuxtData()

      const keyless = await mountCard('google')

      expect(keyless.find('[data-testid="gemini-paid-tier"]').exists())
        .toBe(false)
    })

  it('shows the TypeSafe AI checks inside a saved TypeSafe AI card only',
    async () => {
      const checksStub = {
        ProfileKeysTypesafeChecks: {
          template: '<details data-testid="typesafe-checks" />',
        },
      }
      const mountWithChecks = async (providerId: string) => {
        const wrapper = await mountSuspended(ProviderKeyCard, {
          props: { providerId },
          global: { stubs: checksStub },
        })

        await flushPromises()

        return wrapper
      }

      summaryFor([
        { provider: 'typesafe', hasKey: true },
        { provider: 'anthropic', hasKey: true },
      ])

      const typesafe = await mountWithChecks('typesafe')

      expect(typesafe.find('[data-testid="typesafe-checks"]').exists())
        .toBe(true)

      const anthropic = await mountWithChecks('anthropic')

      expect(anthropic.find('[data-testid="typesafe-checks"]').exists())
        .toBe(false)

      summaryFor([{ provider: 'typesafe', hasKey: false }])
      clearNuxtData()

      const keyless = await mountWithChecks('typesafe')

      expect(keyless.find('[data-testid="typesafe-checks"]').exists())
        .toBe(false)
    })

  it('leaves the input empty and badges a stored key as saved', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: true }])

    const wrapper = await mountCard('anthropic')
    const input = apiKeyInput(wrapper).element as HTMLInputElement

    expect(input.value).toBe('')
    expect(input.placeholder).toBe('Enter a new key to replace the saved one')
    expect(wrapper.find('[data-testid="key-status-saved"]').exists()).toBe(true)
    expect(deleteButton(wrapper)).toBeDefined()
  })

  it('shows the provider-specific placeholder when no key is stored',
    async () => {
      summaryFor([{ provider: 'anthropic', hasKey: false }])

      const wrapper = await mountCard('anthropic')
      const input = apiKeyInput(wrapper).element as HTMLInputElement

      expect(input.placeholder).toBe('sk-ant-api03-xxxx...-xxxx...')
      expect(wrapper.find('[data-testid="key-status-missing"]').exists())
        .toBe(true)
      expect(deleteButton(wrapper)).toBeUndefined()
    })

  it('falls back to the shared placeholder for a provider without one',
    async () => {
      summaryFor([{ provider: 'deepseek', hasKey: false }])

      const wrapper = await mountCard('deepseek')

      expect((apiKeyInput(wrapper).element as HTMLInputElement).placeholder)
        .toBe('xxxx...')
    })

  it('offers no delete button while the key status is unknown', async () => {
    summaryFor([])

    const wrapper = await mountCard('anthropic')

    expect(deleteButton(wrapper)).toBeUndefined()
    expect(wrapper.find('[data-testid="key-status-saved"]').exists())
      .toBe(false)
  })

  it('posts to the keys-table route and clears the input after saving',
    async () => {
      summaryFor([{ provider: 'deepseek', hasKey: false }])

      const useSuccessMessage
        = vi.spyOn(messagesComposable, 'useSuccessMessage')

      const wrapper = await mountCard('deepseek')

      await apiKeyInput(wrapper).setValue('sk-ds-new-key')
      await wrapper.get('form').trigger('submit')

      await vi.waitFor(() => {
        expect(mocks.fetch).toHaveBeenCalledWith(
          '/api/v1/profiles/keys/deepseek',
          expect.objectContaining({
            method: 'post',
            body: { apiKey: 'sk-ds-new-key' },
          }),
        )
        expect(useSuccessMessage).toHaveBeenCalledWith(
          'DeepSeek API key updated successfully',
        )
      })

      await flushPromises()

      expect((apiKeyInput(wrapper).element as HTMLInputElement).value).toBe('')
    })

  it('warns after saving when the provider rejects the key', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])
    mocks.fetch.mockImplementation((url: string) => {
      if (url === '/api/v1/profiles/keys') {
        return Promise.resolve({ keys: mocks.summaryRows })
      }

      if (url === '/api/v1/profiles/keys/check') {
        return Promise.resolve({ status: 'rejected', reason: 'rejected' })
      }

      mocks.summaryRows = [{ provider: 'anthropic', hasKey: true }]

      return Promise.resolve({})
    })

    const useWarningMessage = vi.spyOn(messagesComposable, 'useWarningMessage')
    const useSuccessMessage = vi.spyOn(messagesComposable, 'useSuccessMessage')
    const wrapper = await mountCard('anthropic')

    await apiKeyInput(wrapper).setValue('sk-ant-typo')
    await wrapper.get('form').trigger('submit')

    await vi.waitFor(() => {
      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/keys/check',
        expect.objectContaining({ body: { provider: 'anthropic' } }),
      )
      expect(useWarningMessage).toHaveBeenCalledWith(
        'Saved, but Anthropic did not accept this key',
        expect.any(String),
      )
    })

    expect(useSuccessMessage).not.toHaveBeenCalledWith(
      'Anthropic API key updated successfully',
    )
    expect(wrapper.find('[data-testid="api-key-check-rejected"]').exists())
      .toBe(true)
  })

  it.each(['valid', 'rejected'])(
    'keeps the names of left skill copies in the card when the key is %s',
    async (checkStatus) => {
      summaryFor([{ provider: 'anthropic', hasKey: true }])

      const defaultFetch = mocks.fetch.getMockImplementation()!
      let isFirstSave = true

      mocks.fetch.mockImplementation((url: string, options?: unknown) => {
        if (url === '/api/v1/profiles/keys/check') {
          return Promise.resolve({ status: checkStatus })
        }

        if (url === '/api/v1/profiles/keys/anthropic') {
          const answer = isFirstSave
            ? { leftSkillCopies: ['data-report', 'bsk-c-api'] }
            : undefined

          isFirstSave = false

          return Promise.resolve(answer)
        }

        return defaultFetch(url, options)
      })

      const wrapper = await mountCard('anthropic')
      const boxSelector = '[data-testid="api-key-left-skill-copies"]'

      expect(wrapper.find(boxSelector).exists()).toBe(false)

      for (const key of ['sk-ant-other-workspace', 'sk-ant-once-more']) {
        await apiKeyInput(wrapper).setValue(key)
        await wrapper.get('form').trigger('submit')
        await vi.waitFor(() => {
          expect(wrapper.get(boxSelector).text())
            .toContain('data-report, bsk-c-api')
          expect(apiKeyInput(wrapper).element.value).toBe('')
        })
      }

      expect(wrapper.find('[data-testid="api-key-check-rejected"]').exists())
        .toBe(checkStatus === 'rejected')
    },
  )

  it('counts the copies of the members that stayed after a change of the '
    + 'key of an organization, without names', async () => {
    mocks.fetch.mockImplementation((url: string, options?: unknown) => {
      return Promise.resolve(url.endsWith('/keys/anthropic') && options
        ? { leftSkillCopies: 2 }
        : { keys: [{ provider: 'anthropic', hasKey: true }] })
    })

    const OrganizationCard = defineComponent({
      setup() {
        provideOrganizationKeyPlace('acme')

        return () => h(ProviderKeyCard, { providerId: 'anthropic' })
      },
    })
    const wrapper = await mountSuspended(OrganizationCard)

    await apiKeyInput(wrapper).setValue('sk-ant-other-workspace')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => {
      expect(wrapper.get('[data-testid="api-key-left-skill-copies"]').text())
        .toContain('could not delete 2 copies of skills that members run')
    })
  })

  it('deletes the key only when the countdown ends', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: true }])

    const useSuccessMessage = vi.spyOn(messagesComposable, 'useSuccessMessage')

    const wrapper = await mountCard('anthropic')

    await deleteButton(wrapper)?.trigger('click')
    await flushPromises()

    expect(deleteCalls()).toHaveLength(0)

    confirmDelete(wrapper)

    await vi.waitFor(() => {
      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/keys/anthropic',
        expect.objectContaining({ method: 'delete' }),
      )
      expect(useSuccessMessage).toHaveBeenCalledWith(
        'Anthropic API key deleted successfully',
      )
    })
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it('warns about live skill uploads before the Anthropic key goes', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: true }])

    const defaultFetch = mocks.fetch.getMockImplementation()!

    mocks.fetch.mockImplementation((url: string, options?: unknown) => {
      if (url === '/api/v1/profiles/keys/anthropic/skill-copies') {
        return Promise.resolve({
          skills: [
            { skillId: 'a', name: 'data-report' },
            { skillId: 'b', name: 'claude-api' },
          ],
        })
      }

      return defaultFetch(url, options)
    })

    const wrapper = await mountCard('anthropic')

    confirmDelete(wrapper)

    await vi.waitFor(() => {
      expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
        subtitle: expect.stringContaining('data-report, claude-api'),
      }))
    })
    expect(mocks.confirm.mock.calls[0]![0].subtitle)
      .toContain('Anthropic Console')
  })

  it('asks the uploads route for Anthropic only', async () => {
    summaryFor([{ provider: 'openai', hasKey: true }])

    const wrapper = await mountCard('openai')

    confirmDelete(wrapper)

    await vi.waitFor(() => {
      expect(deleteCalls()).toHaveLength(1)
    })
    expect(mocks.fetch.mock.calls.some(([url]) => {
      return String(url).endsWith('/skill-copies')
    })).toBe(false)
  })

  it('does not delete when the upload warning is declined', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: true }])
    mocks.confirm.mockResolvedValue(null)

    const defaultFetch = mocks.fetch.getMockImplementation()!

    mocks.fetch.mockImplementation((url: string, options?: unknown) => {
      if (url === '/api/v1/profiles/keys/anthropic/skill-copies') {
        return Promise.resolve({
          skills: [{ skillId: 'a', name: 'data-report' }],
        })
      }

      return defaultFetch(url, options)
    })

    const wrapper = await mountCard('anthropic')

    confirmDelete(wrapper)

    await vi.waitFor(() => {
      expect(mocks.confirm).toHaveBeenCalled()
    })
    await flushPromises()

    expect(deleteCalls()).toHaveLength(0)
  })

  it('underlines the provider dashboard link', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])

    const wrapper = await mountCard('anthropic')
    const link = dashboardLink(wrapper, 'platform.claude.com')

    expect(link).toBeDefined()
    expect(link?.classes()).toContain('link')
  })

  it('reads the dashboard link from provider metadata for every card',
    async () => {
      summaryFor([{ provider: 'moonshotai', hasKey: false }])

      const wrapper = await mountCard('moonshotai')
      const link = dashboardLink(wrapper, 'platform.kimi.ai')

      expect(link).toBeDefined()
      expect(link?.classes()).toContain('link')
      expect(link?.attributes('target')).toBe('_blank')
    })

  it('reads the dashboard link from provider metadata for the qwen card',
    async () => {
      summaryFor([{ provider: 'qwen', hasKey: false }])

      const wrapper = await mountCard('qwen')
      const link = dashboardLink(wrapper, 'home.qwencloud.com/api-keys')

      expect(link).toBeDefined()
      expect(link?.classes()).toContain('link')
      expect(link?.attributes('target')).toBe('_blank')
    })

  it('renders the key guide below the key form when a guide is passed',
    async () => {
      summaryFor([{ provider: 'anthropic', hasKey: false }])

      const wrapper = await mountSuspended(ProviderKeyCard, {
        props: { providerId: 'anthropic', guide: guideDoc },
        global: { stubs: guideStubs },
      })

      await flushPromises()

      const form = wrapper.get('form')
      const guide = wrapper.get('[data-testid="key-guide-anthropic"]')

      expect(
        form.element.compareDocumentPosition(guide.element)
        & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

  it('renders no guide when none is passed', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])

    const wrapper = await mountCard('anthropic')

    expect(wrapper.find('[data-testid="key-guide-anthropic"]').exists())
      .toBe(false)
  })

  it('opens the guide when the key is missing', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])

    const wrapper = await mountSuspended(ProviderKeyCard, {
      props: { providerId: 'anthropic', guide: guideDoc },
      global: { stubs: guideStubs },
    })

    await flushPromises()

    const guide = wrapper
      .get('[data-testid="key-guide-anthropic"]')
      .element as HTMLDetailsElement

    expect(guide.open).toBe(true)
  })

  it('keeps the guide closed when the key is saved',
    async () => {
      summaryFor([{ provider: 'anthropic', hasKey: true }])

      const wrapper = await mountSuspended(ProviderKeyCard, {
        props: { providerId: 'anthropic', guide: guideDoc },
        global: { stubs: guideStubs },
      })

      await flushPromises()

      const guide = wrapper
        .get('[data-testid="key-guide-anthropic"]')
        .element as HTMLDetailsElement

      expect(guide.open).toBe(false)
    })

  it('shows the key badge on the first render when the key summary is '
    + 'already cached', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])
    await mountCard('anthropic')

    const wrapper = await mountSuspended(ProviderKeyCard, {
      props: { providerId: 'anthropic' },
    })

    expect(wrapper.find('[data-testid="key-status-missing"]').exists())
      .toBe(true)
  })

  it('passes the card expansion up to its parent', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])

    const wrapper = await mountSuspended(ProviderKeyCard, {
      props: { providerId: 'anthropic', open: true },
    })

    await flushPromises()

    expect(wrapper.emitted('expandedChange')).toEqual([[true]])
  })

  function eventBodies(eventName: string) {
    return mocks.fetch.mock.calls
      .filter(([url, options]) => {
        return url === '/api/v1/events' && options?.body?.event === eventName
      })
      .map(([, options]) => {
        return options.body
      })
  }

  it('tracks key_guide_open for an SSR-open card once the key status '
    + 'resolves to missing', async () => {
    summaryFor([{ provider: 'anthropic', hasKey: false }])

    await mountSuspended(ProviderKeyCard, {
      props: { providerId: 'anthropic', guide: guideDoc, open: true },
      global: { stubs: guideStubs },
    })

    await flushPromises()

    expect(eventBodies('key_guide_open')).toHaveLength(1)
    expect(eventBodies('key_guide_open')[0]).toMatchObject({
      target: 'anthropic',
      value: 0,
      trigger: 'auto',
    })
  })

  it('does not track key_guide_open while the card stays collapsed',
    async () => {
      summaryFor([{ provider: 'anthropic', hasKey: false }])

      await mountSuspended(ProviderKeyCard, {
        props: { providerId: 'anthropic', guide: guideDoc, open: false },
        global: { stubs: guideStubs },
      })

      await flushPromises()

      expect(eventBodies('key_guide_open')).toHaveLength(0)
    })

  it('tracks key_guide_open once the collapsed card later expands',
    async () => {
      summaryFor([{ provider: 'anthropic', hasKey: false }])

      const wrapper = await mountSuspended(ProviderKeyCard, {
        props: { providerId: 'anthropic', guide: guideDoc, open: false },
        global: { stubs: guideStubs },
      })

      await flushPromises()
      await wrapper.setProps({ open: true })
      await nextTick()
      await flushPromises()

      expect(eventBodies('key_guide_open')).toHaveLength(1)
    })

  it('tracks key_guide_open as user when the user expands the card',
    async () => {
      summaryFor([{ provider: 'anthropic', hasKey: false }])

      const wrapper = await mountSuspended(ProviderKeyCard, {
        props: { providerId: 'anthropic', guide: guideDoc, open: false },
        global: { stubs: guideStubs },
      })

      await flushPromises()

      const details = wrapper.get('details').element as HTMLDetailsElement

      await wrapper.get('summary').trigger('click')
      details.open = true
      details.dispatchEvent(new Event('toggle'))
      await flushPromises()

      expect(eventBodies('key_guide_open')).toHaveLength(1)
      expect(eventBodies('key_guide_open')[0]).toMatchObject({
        target: 'anthropic',
        value: 1,
        trigger: 'user',
      })
    })
})
