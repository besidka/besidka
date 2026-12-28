import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectScope } from 'vue'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import type { ColorThemeChoice, SpaceColors } from '#shared/utils/color-themes'

const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
const OCEAN: ColorThemeChoice = { accent: 'blue', neutral: 'slate' }

const mocks = vi.hoisted(() => ({
  head: vi.fn(),
  remember: vi.fn(),
  afterEach: vi.fn(),
  hook: vi.fn(),
}))
const features = ref<{
  colorTheme: ColorThemeChoice | null
  hasOwnColorTheme?: boolean
} | null>(null)
const pageSpace = shallowRef<SpaceColors | null>(null)
const user = ref<{ id: string } | null>(null)
const colorTheme = shallowRef<ColorThemeChoice | null>(null)
const pageColorTheme = shallowRef<ColorThemeChoice | null>(null)

mockNuxtImport('useHead', () => mocks.head)
mockNuxtImport('useFeatures', () => () => ({ features }))
mockNuxtImport('usePageSpace', () => () => pageSpace)
mockNuxtImport('useAuth', () => () => ({ user }))
mockNuxtImport('useRouter', () => () => ({
  afterEach: mocks.afterEach,
  beforeResolve: vi.fn(),
}))
mockNuxtImport('useColorTheme', () => () => ({
  colorTheme,
  readPageColorTheme: () => pageColorTheme.value,
  rememberColorTheme: mocks.remember,
  showColorTheme: (choice: ColorThemeChoice | null) => {
    colorTheme.value = choice
  },
}))

let scope: EffectScope

async function runPlugin(isCached: boolean): Promise<void> {
  const { default: plugin } = await import(
    '../../../app/plugins/12.color-theme'
  )
  const { setup } = plugin as unknown as {
    setup: (nuxtApp: unknown) => void
  }

  scope = effectScope()
  scope.run(() => setup({ payload: { isCached }, hook: mocks.hook }))
}

function navigate(to: string, from: string, failure?: Error): void {
  const handler = mocks.afterEach.mock.lastCall?.[0]

  handler({ path: to }, { path: from }, failure)
}

function showPage(): void {
  mocks.hook.mock.calls.find(([name]) => name === 'page:shown')?.[1]()
}

describe('color theme plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    features.value = null
    user.value = null
    pageSpace.value = null
    colorTheme.value = null
    pageColorTheme.value = null
  })

  afterEach(() => scope.stop())

  it('follows the account on a page made for the person', async () => {
    colorTheme.value = SKY
    features.value = { colorTheme: SKY }
    await runPlugin(false)

    expect(colorTheme.value).toEqual(SKY)

    features.value = { colorTheme: OCEAN }
    await nextTick()

    expect(colorTheme.value).toEqual(OCEAN)
  })

  it('keeps a cached page still and changes it on the next one', async () => {
    pageColorTheme.value = SKY
    await runPlugin(true)
    features.value = { colorTheme: OCEAN }
    await nextTick()

    expect(colorTheme.value).toEqual(SKY)
    expect(mocks.remember).toHaveBeenLastCalledWith(OCEAN)

    navigate('/', '/')
    navigate('/chats/new', '/', new Error('aborted'))
    expect(colorTheme.value).toEqual(SKY)

    navigate('/chats/new', '/')
    expect(colorTheme.value).toEqual(SKY)

    showPage()
    expect(colorTheme.value).toEqual(OCEAN)
  })

  it('does not lose the colors when the features are loading', async () => {
    pageColorTheme.value = SKY
    await runPlugin(true)
    navigate('/guides', '/')
    showPage()

    expect(colorTheme.value).toEqual(SKY)
  })

  it.each([[true], [false]])(
    'removes the copy that an ended session left (cached page: %s)',
    async (isCached) => {
      pageColorTheme.value = SKY
      await runPlugin(isCached)

      expect(mocks.remember).toHaveBeenLastCalledWith(SKY)

      features.value = { colorTheme: null }
      await nextTick()

      expect(colorTheme.value).toEqual(SKY)
      expect(mocks.remember).toHaveBeenLastCalledWith(null)

      navigate('/signin', '/')
      showPage()

      expect(colorTheme.value).toBeNull()
    },
  )

  it('shows the colors of the open organization and keeps no copy', async () => {
    colorTheme.value = OCEAN
    features.value = { colorTheme: SKY, hasOwnColorTheme: true }
    pageSpace.value = { colorTheme: OCEAN, areMemberColorsAllowed: false }
    await runPlugin(false)

    expect(colorTheme.value).toEqual(OCEAN)

    pageSpace.value = null
    await nextTick()

    expect(colorTheme.value).toEqual(SKY)

    pageSpace.value = { colorTheme: OCEAN, areMemberColorsAllowed: true }
    await nextTick()

    expect(colorTheme.value).toEqual(SKY)
    expect(mocks.remember).not.toHaveBeenCalledWith(OCEAN)
  })

  it('has the new colors on the page before it shows', async () => {
    const { dataset } = document.documentElement

    pageColorTheme.value = SKY
    await runPlugin(true)
    navigate('/chats/new', '/')
    showPage()
    expect(dataset).toMatchObject({ accent: 'sky', neutral: 'gray' })

    features.value = { colorTheme: null }
    navigate('/signin', '/chats/new')
    showPage()
    expect(dataset).not.toHaveProperty('accent')
    expect(dataset).not.toHaveProperty('neutral')
  })

  it('changes the open page at once and a left page not at all', async () => {
    const { dataset } = document.documentElement

    colorTheme.value = SKY
    features.value = { colorTheme: SKY }
    await runPlugin(false)

    pageSpace.value = { colorTheme: OCEAN, areMemberColorsAllowed: false }
    await nextTick()
    expect(dataset).toMatchObject({ accent: 'blue', neutral: 'slate' })

    navigate('/help', '/chats/new')
    pageSpace.value = null
    await nextTick()
    expect(colorTheme.value).toEqual(OCEAN)
    expect(dataset).toMatchObject({ accent: 'blue', neutral: 'slate' })

    showPage()
    expect(colorTheme.value).toEqual(SKY)
    expect(dataset).toMatchObject({ accent: 'sky', neutral: 'gray' })
  })

  it('takes the colors away with the sign-out', async () => {
    user.value = { id: '1' }
    features.value = { colorTheme: SKY }
    await runPlugin(false)

    user.value = null
    await nextTick()

    expect(colorTheme.value).toBeNull()
    expect(mocks.remember).toHaveBeenLastCalledWith(null)
  })

  it('leaves the script of the first paint to the server', async () => {
    await runPlugin(true)

    expect(mocks.head).toHaveBeenCalledOnce()
    expect(mocks.head.mock.lastCall?.[0]).not.toHaveProperty('script')
  })
})
