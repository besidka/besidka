import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectScope } from 'vue'
import { effectScope, nextTick, reactive, ref, shallowRef } from 'vue'
import { START_LOCATION } from 'vue-router'
import type { ForcedColorMode } from '#shared/utils/color-themes'

const mocks = vi.hoisted(() => ({
  afterEach: vi.fn(),
  hook: vi.fn(),
}))
const colorMode = reactive({
  preference: 'system',
  value: 'dark',
  forced: false,
})
const pageSpace = shallowRef<{ colorMode: ForcedColorMode | null } | null>(
  null,
)
const forcedMode = ref<ForcedColorMode | null>(null)

mockNuxtImport('useHead', () => vi.fn())
mockNuxtImport('useState', () => () => forcedMode)
mockNuxtImport('useColorMode', () => () => colorMode)
mockNuxtImport('usePageSpace', () => () => pageSpace)
mockNuxtImport('useRouter', () => () => ({
  afterEach: mocks.afterEach,
  beforeResolve: vi.fn(),
}))

let scope: EffectScope

async function runPlugin(): Promise<void> {
  const { default: plugin } = await import(
    '../../../app/plugins/12.color-mode'
  )
  const { setup } = plugin as unknown as {
    setup: (nuxtApp: unknown) => void
  }

  scope = effectScope()
  scope.run(() => setup({ hook: mocks.hook }))
}

/** `@nuxtjs/color-mode` goes first and takes a forced mode back. */
function navigate(to: string, from: string | null): void {
  colorMode.forced = false
  colorMode.value = 'dark'
  mocks.afterEach.mock.lastCall?.[0](
    { path: to },
    from === null ? START_LOCATION : { path: from },
  )
}

function finish(name: 'page:finish' | 'page:loading:end'): void {
  mocks.hook.mock.calls.find(([hookName]) => hookName === name)?.[1]()
}

describe('the light or dark mode of a space', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'matchMedia')
      .mockReturnValue({ matches: true } as MediaQueryList)
    Object.assign(colorMode, {
      preference: 'system', value: 'dark', forced: false,
    })
    forcedMode.value = null
    pageSpace.value = null
  })

  afterEach(() => {
    scope.stop()
    vi.restoreAllMocks()
  })

  it('changes nothing without a forced mode', async () => {
    pageSpace.value = { colorMode: null }
    await runPlugin()
    navigate('/chats/new', null)
    finish('page:finish')

    expect(colorMode)
      .toEqual({ preference: 'system', value: 'dark', forced: false })
  })

  it('keeps the mode that the server has set', async () => {
    pageSpace.value = { colorMode: 'light' }
    forcedMode.value = 'light'
    await runPlugin()
    navigate('/chats/new', null)

    expect(colorMode)
      .toEqual({ preference: 'system', value: 'light', forced: true })
  })

  it('changes at once with the space, and gives the own mode back',
    async () => {
      await runPlugin()
      pageSpace.value = { colorMode: 'light' }
      await nextTick()

      expect(colorMode).toMatchObject({ value: 'light', forced: true })

      pageSpace.value = null
      await nextTick()

      expect(colorMode).toMatchObject({ value: 'dark', forced: false })

      colorMode.preference = 'light'
      pageSpace.value = { colorMode: 'dark' }
      await nextTick()
      pageSpace.value = null
      await nextTick()

      expect(colorMode)
        .toEqual({ preference: 'light', value: 'light', forced: false })
    })

  it.each(['page:finish', 'page:loading:end'] as const)(
    'keeps the page that is left in its mode until %s',
    async (hookName) => {
      pageSpace.value = { colorMode: 'light' }
      await runPlugin()
      navigate('/help', '/chats/new')
      pageSpace.value = null
      await nextTick()

      expect(colorMode).toMatchObject({ value: 'light', forced: true })

      finish(hookName)

      expect(colorMode).toMatchObject({ value: 'dark', forced: false })

      navigate('/chats/new', '/help')
      pageSpace.value = { colorMode: 'light' }
      await nextTick()

      expect(colorMode).toMatchObject({ value: 'dark', forced: false })

      finish(hookName)

      expect(colorMode).toMatchObject({ value: 'light', forced: true })
    },
  )
})
