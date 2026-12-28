import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectScope } from 'vue'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import type { ColorThemeChoice } from '#shared/utils/color-themes'

const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
const OCEAN: ColorThemeChoice = { accent: 'blue', neutral: 'slate' }

const mocks = vi.hoisted(() => ({
  head: vi.fn(),
  remember: vi.fn(),
  afterEach: vi.fn(),
}))
const features = ref<{ colorTheme: ColorThemeChoice | null } | null>(null)
const user = ref<{ id: string } | null>(null)
const colorTheme = shallowRef<ColorThemeChoice | null>(null)
const pageColorTheme = shallowRef<ColorThemeChoice | null>(null)

mockNuxtImport('useHead', () => mocks.head)
mockNuxtImport('useFeatures', () => () => ({ features }))
mockNuxtImport('useAuth', () => () => ({ user }))
mockNuxtImport('useRouter', () => () => ({
  afterEach: mocks.afterEach,
  beforeResolve: vi.fn(),
}))
mockNuxtImport('useColorTheme', () => () => ({
  colorTheme,
  readPageColorTheme: () => pageColorTheme.value,
  rememberColorTheme: mocks.remember,
  applyColorTheme: (choice: ColorThemeChoice | null) => {
    colorTheme.value = choice
    mocks.remember(choice)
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
  scope.run(() => setup({ payload: { isCached } }))
}

function navigate(to: string, from: string, failure?: Error): void {
  const handler = mocks.afterEach.mock.lastCall?.[0]

  handler({ path: to }, { path: from }, failure)
}

describe('color theme plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    features.value = null
    user.value = null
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
    expect(colorTheme.value).toEqual(OCEAN)
  })

  it('does not lose the colors when the features are loading', async () => {
    pageColorTheme.value = SKY
    await runPlugin(true)
    navigate('/guides', '/')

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

      expect(colorTheme.value).toBeNull()
    },
  )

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
