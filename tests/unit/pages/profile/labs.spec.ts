import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import LabsPage from '../../../../app/pages/profile/labs.vue'
import ProfileLayout from '../../../../app/layouts/profile.vue'

const mocks = vi.hoisted(() => ({
  fetchData: vi.fn(),
  refresh: vi.fn(),
  fetch: vi.fn(),
  error: vi.fn(),
  refreshFeatures: vi.fn(),
  keyStatus: vi.fn(),
  openPanel: vi.fn(),
  navigateTo: vi.fn(),
  refreshGoogle: vi.fn(),
  confirm: vi.fn(),
}))

const space = ref<{ name: string, offFeatures: string[] } | null>(null)
const connectorsActive = ref<boolean>(false)
const googleConnection = ref<Record<string, unknown> | null>(null)

mockNuxtImport('useFetch', () => mocks.fetchData)
mockNuxtImport('useFeature', () => {
  return () => computed(() => ({
    enabled: connectorsActive.value,
    active: connectorsActive.value,
    variant: null,
  }))
})
mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('usePageSpace', () => () => space)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useGoogleConnection', () => {
  return () => ({ data: googleConnection, refresh: mocks.refreshGoogle })
})
mockNuxtImport('useSidePanel', () => {
  return () => ({ open: mocks.openPanel })
})
mockNuxtImport('useFeatures', () => {
  return () => ({
    features: ref(null),
    refreshFeatures: mocks.refreshFeatures,
  })
})
mockNuxtImport('useLazyFetch', () => {
  return () => ({ data: ref(null) })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({ keyStatusForProvider: mocks.keyStatus })
})

function createFeature(overrides: Record<string, unknown> = {}) {
  return {
    key: 'artifacts',
    title: 'Artifacts',
    description: 'Interactive documents and apps rendered next to the chat.',
    stage: 'internal',
    spend: 'none',
    optIn: 'none',
    requires: { keyKinds: [] },
    parent: null,
    optedIn: true,
    active: true,
    ...overrides,
  }
}

const llmBridge = createFeature({
  key: 'artifacts.llm-bridge',
  title: 'Artifacts that call a model',
  description: 'Artifacts that ask a model questions with your API keys.',
  spend: 'foreground',
  optIn: 'required',
  requires: { keyKinds: ['provider'] },
  parent: 'artifacts',
  optedIn: false,
  active: false,
})

interface MountOptions {
  route?: string
  features?: Array<Record<string, unknown>>
  objectedToExperiments?: boolean
  status?: string
  error?: unknown
  data?: unknown
}

async function mountPage(options: MountOptions = {}) {
  const data = options.data === undefined
    ? {
      features: options.features ?? [createFeature(), llmBridge],
      objectedToExperiments: options.objectedToExperiments ?? false,
    }
    : options.data

  mocks.fetchData.mockReturnValue({
    data: ref(data),
    status: ref(options.status ?? 'success'),
    error: ref(options.error ?? null),
    refresh: mocks.refresh,
  })

  return mountSuspended(LabsPage, { route: options.route ?? '/profile/labs' })
}

async function flushPromises() {
  for (let tick = 0; tick < 8; tick += 1) {
    await Promise.resolve()
  }
}

enableAutoUnmount(afterEach)

describe('profile labs page', () => {
  beforeEach(() => {
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    mocks.fetchData.mockReset()
    mocks.refresh.mockReset().mockResolvedValue(undefined)
    mocks.fetch.mockReset().mockResolvedValue({})
    mocks.error.mockReset()
    mocks.refreshFeatures.mockReset().mockResolvedValue(undefined)
    mocks.keyStatus.mockReset().mockReturnValue('saved')
    mocks.openPanel.mockReset()
    mocks.navigateTo.mockReset().mockResolvedValue(undefined)
    mocks.refreshGoogle.mockReset().mockResolvedValue(undefined)
    mocks.confirm.mockReset().mockResolvedValue({ label: 'Turn off', index: 0 })
    googleConnection.value = null
    space.value = null
    connectorsActive.value = false
  })

  it('renders accessible features grouped under their parent', async () => {
    const wrapper = await mountPage()
    const card = wrapper.get('[data-testid="labs-feature-artifacts"]')

    expect(card.text()).toContain('Artifacts')
    expect(card.text()).toContain('Internal')
    expect(card.find('[data-testid="labs-row-artifacts.llm-bridge"]')
      .exists()).toBe(true)
    expect(wrapper.find('[data-testid="labs-feature-artifacts.llm-bridge"]')
      .exists()).toBe(false)
  })

  it('leaves out what the organization of the space turned off', async () => {
    const dictation = createFeature({
      key: 'voice-input', title: 'Dictation', optIn: 'required',
    })
    const features = [createFeature(), llmBridge, dictation]

    space.value = { name: 'Acme', offFeatures: ['artifacts'] }

    const wrapper = await mountPage({ features })

    expect(wrapper.text()).not.toContain('Artifacts')
    expect(wrapper.text()).toContain('Dictation')
    expect(wrapper.text()).not.toContain('Acme turned off')

    space.value = null
    await nextTick()

    expect(wrapper.text()).toContain('Artifacts')
  })

  it('shows a toggle on every feature: opt-out on, opt-in off by default',
    async () => {
      const wrapper = await mountPage()
      const optInToggle = wrapper.get(
        '[data-testid="labs-toggle-artifacts.llm-bridge"]',
      )
      const optOutToggle = wrapper.get('[data-testid="labs-toggle-artifacts"]')

      expect((optInToggle.element as HTMLInputElement).checked).toBe(false)
      expect((optOutToggle.element as HTMLInputElement).checked).toBe(true)
      expect(wrapper.get('[data-testid="labs-spend-artifacts.llm-bridge"]')
        .text()).toBe('Uses your API keys')
      expect(wrapper.find('[data-testid="labs-spend-artifacts"]').exists())
        .toBe(false)
    })

  it('shows the feature name on every row, including the first of a section',
    async () => {
      const wrapper = await mountPage()
      const firstRowTitle = wrapper.get('[id="labs-title-artifacts"]')

      expect(firstRowTitle.text()).toBe('Artifacts')
      expect(firstRowTitle.classes()).not.toContain('sr-only')
      expect(wrapper.get('[id="labs-title-artifacts.llm-bridge"]').text())
        .toBe('Artifacts that call a model')
    })

  it('saves an opt-out when an enabled feature is switched off', async () => {
    const wrapper = await mountPage()

    await wrapper.get('[data-testid="labs-toggle-artifacts"]').setValue(false)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/profiles/features/artifacts/opt-in',
      { method: 'POST', body: { optedIn: false } },
    )
    expect(mocks.refreshFeatures).toHaveBeenCalled()
  })

  it('saves an opt-in, then refreshes the page data and the features state',
    async () => {
      const wrapper = await mountPage()

      await wrapper.get('[data-testid="labs-toggle-artifacts.llm-bridge"]')
        .setValue(true)
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/features/artifacts.llm-bridge/opt-in',
        { method: 'POST', body: { optedIn: true } },
      )
      expect(mocks.refresh).toHaveBeenCalled()
      expect(mocks.refreshFeatures).toHaveBeenCalled()
      expect(mocks.error).not.toHaveBeenCalled()
    })

  it('keeps the toggle on after a save that refreshes real data', async () => {
    const data = ref({
      features: [createFeature(), llmBridge],
      objectedToExperiments: false,
    })

    mocks.refresh.mockImplementation(async () => {
      data.value = {
        features: [createFeature(), { ...llmBridge, optedIn: true }],
        objectedToExperiments: false,
      }
    })
    mocks.fetchData.mockReturnValue({
      data,
      status: ref('success'),
      error: ref(null),
      refresh: mocks.refresh,
    })

    const wrapper = await mountSuspended(LabsPage)
    const selector = '[data-testid="labs-toggle-artifacts.llm-bridge"]'

    await wrapper.get(selector).setValue(true)
    await flushPromises()
    await nextTick()

    expect((wrapper.get(selector).element as HTMLInputElement).checked)
      .toBe(true)
  })

  it('ignores a second change while saving and restores the checkbox',
    async () => {
      mocks.fetch.mockImplementation(() => {
        return new Promise(() => {})
      })

      const wrapper = await mountPage()
      const selector = '[data-testid="labs-toggle-artifacts.llm-bridge"]'

      await wrapper.get(selector).setValue(true)
      await flushPromises()
      await wrapper.get(selector).setValue(false)
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledTimes(1)
      expect((wrapper.get(selector).element as HTMLInputElement).checked)
        .toBe(true)
    })

  it('hints that a child needs its switched-off parent turned on first',
    async () => {
      const wrapper = await mountPage({
        features: [
          createFeature({ optedIn: false, active: false }),
          createFeature({
            key: 'artifacts.react',
            title: 'React artifacts',
            parent: 'artifacts',
            active: false,
          }),
        ],
      })

      expect(wrapper.get('[data-testid="labs-parent-hint-artifacts.react"]')
        .text()).toContain('Turn on Artifacts first')
    })

  it('hints that a child needs its opt-in parent turned on first',
    async () => {
      const wrapper = await mountPage({
        features: [
          createFeature({
            key: 'research.custom',
            title: 'Custom research',
            spend: 'foreground',
            optIn: 'required',
            optedIn: false,
          }),
          createFeature({
            key: 'research.custom.max',
            title: 'Custom research, maximum depth',
            spend: 'foreground',
            optIn: 'required',
            parent: 'research.custom',
          }),
        ],
      })

      expect(wrapper.get(
        '[data-testid="labs-parent-hint-research.custom.max"]',
      ).text()).toContain('Turn on Custom research first')
    })

  it('describes a child toggle by its parent hint only while the parent is off',
    async () => {
      const childKey = 'artifacts.react'
      const hintId = `labs-parent-hint-${childKey}`
      const childToggle = `[data-testid="labs-toggle-${childKey}"]`

      const off = await mountPage({
        features: [
          createFeature({ optedIn: false, active: false }),
          createFeature({
            key: childKey,
            title: 'React artifacts',
            parent: 'artifacts',
            active: false,
          }),
        ],
      })

      expect(off.get(childToggle).attributes('aria-describedby'))
        .toContain(hintId)
      expect(off.get(`[id="${hintId}"]`).text())
        .toContain('Turn on Artifacts first')

      const on = await mountPage({
        features: [
          createFeature(),
          createFeature({
            key: childKey,
            title: 'React artifacts',
            parent: 'artifacts',
            active: true,
          }),
        ],
      })

      expect(on.get(childToggle).attributes('aria-describedby'))
        .not.toContain(hintId)
    })

  describe('parent and child dependency', () => {
    const drive = createFeature({
      key: 'google.drive',
      title: 'Google Drive',
      description: 'Attach files from your Google Drive.',
      optIn: 'required',
      optedIn: false,
      active: false,
    })
    const ownClient = createFeature({
      key: 'google.byo',
      title: 'Your own Google client',
      description: 'Connect Google with your own OAuth client.',
      optIn: 'required',
      parent: 'google.drive',
      optedIn: true,
      active: false,
    })
    const gmail = createFeature({
      key: 'google.gmail',
      title: 'Gmail',
      description: 'Search and read your mail.',
      optIn: 'required',
      parent: 'google.byo',
      optedIn: true,
      active: false,
    })
    const gmailToggle = '[data-testid="labs-toggle-google.gmail"]'
    const missingClient = '[data-testid="labs-google-byo-missing-client"]'

    function savedKeys(): string[] {
      return mocks.fetch.mock.calls.map((call) => {
        return String(call[0])
      })
    }

    it('shows a child off, disabled and dimmed while an ancestor is off',
      async () => {
        const wrapper = await mountPage({ features: [drive, ownClient, gmail] })
        const toggle = wrapper.get(gmailToggle)

        expect((toggle.element as HTMLInputElement).checked).toBe(false)
        expect(toggle.attributes('disabled')).toBeDefined()
        expect(wrapper.get('[data-testid="labs-row-google.gmail"]').classes())
          .toContain('opacity-60')
        expect(wrapper.get('[data-testid="labs-row-google.drive"]').classes())
          .not.toContain('opacity-60')
      })

    it('lists every switched-off ancestor in the hint, root first',
      async () => {
        const wrapper = await mountPage({ features: [drive, ownClient, gmail] })
        const hint = wrapper.get('[data-testid="labs-parent-hint-google.gmail"]')

        expect(hint.text()).toBe('Turn on Google Drive first')

        const withTwoOff = await mountPage({
          features: [drive, { ...ownClient, optedIn: false }, gmail],
        })

        expect(withTwoOff.get(
          '[data-testid="labs-parent-hint-google.gmail"]',
        ).text()).toBe('Turn on Google Drive and Your own Google client first')
      })

    it('enables the child again, with its own choice, once ancestors are on',
      async () => {
        const wrapper = await mountPage({
          features: [{ ...drive, optedIn: true }, ownClient, gmail],
        })
        const toggle = wrapper.get(gmailToggle)

        expect((toggle.element as HTMLInputElement).checked).toBe(true)
        expect(toggle.attributes('disabled')).toBeUndefined()
        expect(wrapper.find('[data-testid="labs-parent-hint-google.gmail"]')
          .exists()).toBe(false)
        expect(wrapper.get('[data-testid="labs-row-google.gmail"]').classes())
          .not.toContain('opacity-60')
      })

    it('ignores a change on a disabled child and saves nothing', async () => {
      const wrapper = await mountPage({ features: [drive, ownClient, gmail] })

      await wrapper.get(gmailToggle).trigger('change')
      await flushPromises()

      expect(mocks.fetch).not.toHaveBeenCalled()
      expect((wrapper.get(gmailToggle).element as HTMLInputElement).checked)
        .toBe(false)
    })

    it('saves only the parent when the parent is toggled on', async () => {
      const wrapper = await mountPage({ features: [drive, ownClient, gmail] })

      await wrapper.get('[data-testid="labs-toggle-google.drive"]')
        .setValue(true)
      await flushPromises()

      expect(savedKeys()).toEqual([
        '/api/v1/profiles/features/google.drive/opt-in',
      ])
    })

    it('refreshes the Google status after a google flag is saved', async () => {
      const wrapper = await mountPage({ features: [drive, ownClient, gmail] })

      await wrapper.get('[data-testid="labs-toggle-google.drive"]')
        .setValue(true)
      await flushPromises()

      expect(mocks.refreshGoogle).toHaveBeenCalledTimes(1)
    })

    it('does not refresh the Google status for another flag', async () => {
      const wrapper = await mountPage()

      await wrapper.get('[data-testid="labs-toggle-artifacts"]').setValue(false)
      await flushPromises()

      expect(mocks.refreshGoogle).not.toHaveBeenCalled()
    })

    describe('own Google client warning', () => {
      const activeFeatures = [
        { ...drive, optedIn: true },
        { ...ownClient, optedIn: true, active: true },
      ]

      it('shows when the client is on and no own client is saved',
        async () => {
          googleConnection.value = { byo: { hasClient: false } }

          const wrapper = await mountPage({ features: activeFeatures })
          const alert = wrapper.get(missingClient)

          expect(alert.attributes('role')).toBe('alert')
          expect(alert.text()).toContain(
            'Your own Google client is not saved yet.',
          )
          expect(alert.text()).toContain('Add it in API Keys → Google')
          const link = alert.get('a, [to]')

          expect(link.attributes('href') ?? link.attributes('to'))
            .toBe('/profile/keys?tab=google')
          expect(wrapper.get('[data-testid="labs-row-google.byo"]')
            .find(missingClient).exists()).toBe(true)
        })

      it('hides when a client is saved, there is no byo part or no data',
        async () => {
          googleConnection.value = { byo: { hasClient: true } }

          const saved = await mountPage({ features: activeFeatures })

          expect(saved.find(missingClient).exists()).toBe(false)

          googleConnection.value = { connection: null }

          const withoutByo = await mountPage({ features: activeFeatures })

          expect(withoutByo.find(missingClient).exists()).toBe(false)

          googleConnection.value = null

          const withoutData = await mountPage({ features: activeFeatures })

          expect(withoutData.find(missingClient).exists()).toBe(false)
        })

      describe('removal confirmation', () => {
        const driveToggle = '[data-testid="labs-toggle-google.drive"]'
        const byoToggle = '[data-testid="labs-toggle-google.byo"]'
        const enabledFeatures = [
          { ...drive, optedIn: true, active: true },
          { ...ownClient, optedIn: true, active: true },
          { ...gmail, optedIn: true, active: true },
        ]

        beforeEach(() => {
          googleConnection.value = { byo: { hasClient: true } }
        })

        it.each([
          ['google.byo', byoToggle, 'Your own Google client'],
          ['google.drive', driveToggle, 'Google Drive'],
        ])('asks before turning off %s with a saved client', async (
          flag,
          selector,
          title,
        ) => {
          const wrapper = await mountPage({ features: enabledFeatures })

          await wrapper.get(selector).setValue(false)
          await flushPromises()

          expect(mocks.confirm).toHaveBeenCalledTimes(1)
          expect(mocks.confirm).toHaveBeenCalledWith({
            text: `Turn off ${title}?`,
            subtitle: 'Your saved Google OAuth client will be deleted and '
              + 'Besidka removes its access at Google. To use it again, you '
              + 'will enter the client ID and secret again.',
            alert: true,
            actions: ['Turn off'],
            labelDecline: 'Cancel',
          })
          expect(savedKeys()).toEqual([
            `/api/v1/profiles/features/${flag}/opt-in`,
          ])
          expect(mocks.fetch.mock.calls[0]?.[1]).toMatchObject({
            body: { optedIn: false },
          })
        })

        it('sends nothing and restores the checkbox when declined',
          async () => {
            mocks.confirm.mockResolvedValue(null)

            const wrapper = await mountPage({ features: enabledFeatures })

            await wrapper.get(byoToggle).setValue(false)
            await flushPromises()

            expect(mocks.confirm).toHaveBeenCalledTimes(1)
            expect(mocks.fetch).not.toHaveBeenCalled()
            expect(
              (wrapper.get(byoToggle).element as HTMLInputElement).checked,
            ).toBe(true)
          })

        it('does not ask without a saved client', async () => {
          googleConnection.value = { byo: { hasClient: false } }

          const wrapper = await mountPage({ features: enabledFeatures })

          await wrapper.get(byoToggle).setValue(false)
          await flushPromises()

          expect(mocks.confirm).not.toHaveBeenCalled()
          expect(savedKeys()).toEqual([
            '/api/v1/profiles/features/google.byo/opt-in',
          ])
        })

        it('does not ask when turning on', async () => {
          const wrapper = await mountPage({
            features: [
              { ...drive, optedIn: true, active: true },
              { ...ownClient, optedIn: false, active: false },
            ],
          })

          await wrapper.get(byoToggle).setValue(true)
          await flushPromises()

          expect(mocks.confirm).not.toHaveBeenCalled()
          expect(savedKeys()).toEqual([
            '/api/v1/profiles/features/google.byo/opt-in',
          ])
        })

        it('does not ask for a feature below the own client', async () => {
          const wrapper = await mountPage({ features: enabledFeatures })

          await wrapper.get(gmailToggle).setValue(false)
          await flushPromises()

          expect(mocks.confirm).not.toHaveBeenCalled()
          expect(savedKeys()).toEqual([
            '/api/v1/profiles/features/google.gmail/opt-in',
          ])
        })
      })

      it('hides while the own client opt-in is off', async () => {
        googleConnection.value = { byo: { hasClient: false } }

        const wrapper = await mountPage({
          features: [
            { ...drive, optedIn: true },
            { ...ownClient, optedIn: false },
          ],
        })

        expect(wrapper.find(missingClient).exists()).toBe(false)
      })
    })
  })

  it('rolls the toggle back and shows the error when saving fails',
    async () => {
      let rejectSave: (reason: unknown) => void = () => {}

      mocks.fetch.mockImplementation(() => {
        return new Promise((_resolve, reject) => {
          rejectSave = reject
        })
      })

      const wrapper = await mountPage()
      const selector = '[data-testid="labs-toggle-artifacts.llm-bridge"]'

      await wrapper.get(selector).setValue(true)
      await flushPromises()

      const pendingToggle = wrapper.get(selector).element as HTMLInputElement

      expect(pendingToggle.checked).toBe(true)
      expect(wrapper.get(selector).attributes('aria-busy')).toBe('true')

      rejectSave(Object.assign(new Error('Not found'), {
        data: { message: 'Not found', why: 'feature_unavailable' },
      }))
      await flushPromises()

      const toggle = wrapper.get(selector).element as HTMLInputElement

      expect(toggle.checked).toBe(false)
      expect(wrapper.get(selector).attributes('aria-busy')).toBe('false')
      expect(mocks.error).toHaveBeenCalledWith('Not found', expect.anything())
      expect(mocks.refreshFeatures).not.toHaveBeenCalled()
    })

  it('links a readiness hint to the keys page when a key kind is missing',
    async () => {
      mocks.keyStatus.mockReturnValue('missing')

      const wrapper = await mountPage()
      const hint = wrapper.get(
        '[data-testid="labs-readiness-artifacts.llm-bridge-provider"]',
      )

      expect(hint.attributes('href') ?? hint.attributes('to')).toBe('/profile/keys')
      expect(hint.text()).toContain('Needs an API key')
    })

  it('hides readiness hints while the key summary is unknown', async () => {
    mocks.keyStatus.mockReturnValue('unknown')

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid^="labs-readiness-"]').exists())
      .toBe(false)
  })

  it('shows the empty state and still the experiments switch', async () => {
    const wrapper = await mountPage({ features: [] })

    expect(wrapper.get('[data-testid="labs-empty"]').text())
      .toContain('No experimental features are available')
    expect(wrapper.find('[data-testid="labs-experiments-toggle"]').exists())
      .toBe(true)
  })

  it('shows the error state with a retry button', async () => {
    const wrapper = await mountPage({
      data: null,
      error: new Error('failed'),
      status: 'error',
    })

    expect(wrapper.find('[data-testid="labs-error"]').exists()).toBe(true)

    await wrapper.get('[data-testid="labs-retry"]').trigger('click')

    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('shows skeletons while loading', async () => {
    const wrapper = await mountPage({ data: null, status: 'pending' })

    expect(wrapper.findAll('[data-testid="labs-skeleton"]').length)
      .toBeGreaterThan(0)
  })

  it('has the experiments switch on by default with the objection notice',
    async () => {
      const wrapper = await mountPage()
      const toggle = wrapper.get('[data-testid="labs-experiments-toggle"]')

      expect((toggle.element as HTMLInputElement).checked).toBe(true)
      expect(wrapper.get('[data-testid="labs-experiments-notice"]').text())
        .toContain('You can object to this at any time by turning it off')
    })

  it('records an objection when the experiments switch is turned off',
    async () => {
      const wrapper = await mountPage()

      await wrapper.get('[data-testid="labs-experiments-toggle"]')
        .setValue(false)
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/features/experiments',
        { method: 'POST', body: { objected: true } },
      )
      expect(mocks.refreshFeatures).toHaveBeenCalled()
    })

  it('shows the switch off for a user who objected', async () => {
    const wrapper = await mountPage({ objectedToExperiments: true })
    const toggle = wrapper.get('[data-testid="labs-experiments-toggle"]')

    expect((toggle.element as HTMLInputElement).checked).toBe(false)
  })

  it('never uses paid-tier wording', async () => {
    const wrapper = await mountPage()
    const text = wrapper.text().toLowerCase()

    for (const word of ['premium', 'exclusive', 'members', 'early access']) {
      expect(text).not.toContain(word)
    }

    expect(text).toContain('may change or be removed')
  })

  it('is the last tab of the profile layout', async () => {
    const layout = await mountSuspended(ProfileLayout, {
      global: { stubs: { NuxtPage: true, SidebarThemeSwitcher: true } },
    })
    const tabs = layout.findAll('nav[aria-label="Account sections"] a')

    expect(tabs).toHaveLength(7)
    expect(tabs.at(-1)?.text()).toBe('Labs')
  })

  describe('Run code setting', () => {
    const codeExecution = createFeature({
      key: 'code-execution',
      title: 'Run code',
      description: 'Let the model run code in the provider sandbox.',
      spend: 'foreground',
      optIn: 'required',
      optedIn: true,
      active: true,
    })
    const settingRow = '[data-testid="labs-run-code-permission-row"]'

    it('shows the setting in its own row below Run code', async () => {
      connectorsActive.value = true

      const wrapper = await mountPage({ features: [codeExecution] })
      const rows = wrapper.findAll('li')

      expect(rows.map(row => row.attributes('data-testid'))).toEqual([
        'labs-row-code-execution',
        'labs-run-code-permission-row',
      ])
    })

    it('waits for the saved opt-in before it shows the setting', async () => {
      connectorsActive.value = true
      mocks.fetch.mockReturnValue(new Promise(() => {}))

      const wrapper = await mountPage({
        features: [createFeature({
          ...codeExecution,
          optedIn: false,
          active: false,
        })],
      })

      expect(wrapper.find(settingRow).exists()).toBe(false)

      await wrapper.get('[data-testid="labs-toggle-code-execution"]')
        .trigger('change')
      await flushPromises()

      expect(wrapper.find(settingRow).exists()).toBe(false)
    })

    it('hides the setting without tool approvals', async () => {
      const wrapper = await mountPage({ features: [codeExecution] })

      expect(wrapper.find(settingRow).exists()).toBe(false)
    })
  })

  describe('Besidka tools', () => {
    const besidkaTools = createFeature({
      key: 'besidka-tools',
      title: 'Besidka tools',
      description: 'Let the model use your Besidka data and tools in chats, '
        + 'with your permission for each tool.',
      optIn: 'required',
      optedIn: true,
      active: true,
    })
    const openButton = '[data-testid="labs-besidka-tool-permissions-open"]'

    it('shows Tool permissions under the opt-in once it is on', async () => {
      const wrapper = await mountPage({ features: [besidkaTools] })
      const row = wrapper.get('[data-testid="labs-row-besidka-tools"]')

      expect(row.text()).toContain('Besidka tools')
      expect(row.text()).toContain('with your permission for each tool')
      expect(row.get(openButton).text()).toBe('Tool permissions')
    })

    it('hides Tool permissions while the opt-in is off and on other rows',
      async () => {
        const off = await mountPage({
          features: [createFeature({
            ...besidkaTools,
            optedIn: false,
            active: false,
          })],
        })

        expect(off.find(openButton).exists()).toBe(false)

        const other = await mountPage({ features: [createFeature()] })

        expect(other.find(openButton).exists()).toBe(false)
      })

    it('opens the permissions panel from the button', async () => {
      const wrapper = await mountPage({ features: [besidkaTools] })

      await wrapper.get(openButton).trigger('click')

      expect(mocks.openPanel).toHaveBeenCalledWith(expect.objectContaining({
        viewKey: 'besidka-tool-permissions',
        title: 'Besidka tool permissions',
      }))
    })

    it('goes to the Connectors page from the button when connectors are on',
      async () => {
        connectorsActive.value = true

        const wrapper = await mountPage({ features: [besidkaTools] })

        await wrapper.get(openButton).trigger('click')

        expect(mocks.navigateTo).toHaveBeenCalledWith(
          '/chats/connectors?panel=besidka-tool-permissions',
        )
        expect(mocks.openPanel).not.toHaveBeenCalled()
      })

    it('forwards an old panel link to the Connectors page when connectors '
      + 'are on', async () => {
      connectorsActive.value = true

      await mountPage({
        features: [besidkaTools],
        route: '/profile/labs?panel=besidka-tool-permissions',
      })
      await flushPromises()

      expect(mocks.navigateTo).toHaveBeenCalledWith(
        '/chats/connectors?panel=besidka-tool-permissions',
        { replace: true },
      )
      expect(mocks.openPanel).not.toHaveBeenCalled()
    })

    it('opens the panel from the search link and clears the query',
      async () => {
        await mountPage({
          features: [besidkaTools],
          route: '/profile/labs?panel=besidka-tool-permissions',
        })
        await flushPromises()

        expect(mocks.openPanel).toHaveBeenCalledTimes(1)
        expect(mocks.navigateTo).toHaveBeenCalledWith(
          { path: '/profile/labs', query: {} },
          { replace: true },
        )
      })

    it('does not open the panel from the link while the opt-in is off',
      async () => {
        await mountPage({
          features: [createFeature({
            ...besidkaTools,
            optedIn: false,
            active: false,
          })],
          route: '/profile/labs?panel=besidka-tool-permissions',
        })
        await flushPromises()

        expect(mocks.openPanel).not.toHaveBeenCalled()
      })
  })
  it('shows the background cost limit only while the feature is on',
    async () => {
      const parent = createFeature({
        key: 'tool-approvals',
        title: 'Tool approvals',
      })
      const row = '[data-testid="labs-background-cost-limit-row"]'
      const off = createFeature({
        key: 'tool-approvals.background',
        title: 'Background tasks',
        spend: 'background',
        optIn: 'required',
        parent: 'tool-approvals',
        optedIn: false,
        active: false,
      })
      const withoutLimit = await mountPage({ features: [parent, off] })
      const withLimit = await mountPage({
        features: [parent, { ...off, optedIn: true, active: true }],
      })

      expect(withoutLimit.find(row).exists()).toBe(false)
      expect(withLimit.get('[data-testid="labs-feature-tool-approvals"]')
        .find(row).exists()).toBe(true)
    })
})
