import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHooks } from 'hookable'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const currentRoute = ref<{ meta: { layout?: string } }>({ meta: {} })

mockNuxtImport('useRouter', () => () => ({
  currentRoute,
  afterEach: vi.fn(),
  beforeResolve: vi.fn(),
}))

async function runPlugin() {
  const { default: plugin } = await import(
    '../../../app/plugins/11.page-shown.client'
  )
  const { setup } = plugin as unknown as {
    setup: (nuxtApp: unknown) => void
  }
  const hooks = createHooks<Record<string, () => void>>()
  const onShown = vi.fn()

  setup(hooks)
  hooks.hook('page:shown', onShown)

  return { hooks, onShown }
}

describe('page:shown', () => {
  beforeEach(() => {
    currentRoute.value = { meta: { layout: 'organization' } }
  })

  it('waits for a layout that is ready later than its page', async () => {
    const { hooks, onShown } = await runPlugin()

    await hooks.callHook('layout:shown')
    onShown.mockClear()

    currentRoute.value = { meta: { layout: 'profile' } }
    await hooks.callHook('page:finish')
    await hooks.callHook('page:loading:end')
    expect(onShown).not.toHaveBeenCalled()

    await hooks.callHook('layout:shown')
    expect(onShown).toHaveBeenCalledOnce()
  })

  it.each(['page:finish', 'page:loading:end'])(
    'comes with %s when the layout stays',
    async (hookName) => {
      const { hooks, onShown } = await runPlugin()

      await hooks.callHook('layout:shown')
      onShown.mockClear()

      currentRoute.value = { meta: { layout: 'organization' } }
      await hooks.callHook(hookName)
      expect(onShown).toHaveBeenCalledOnce()
    },
  )

  it('does not wait after a way back to the shown layout', async () => {
    currentRoute.value = { meta: {} }

    const { hooks, onShown } = await runPlugin()

    await hooks.callHook('layout:shown')
    onShown.mockClear()

    currentRoute.value = { meta: { layout: 'profile' } }
    await hooks.callHook('page:finish')
    currentRoute.value = { meta: { layout: 'default' } }
    await hooks.callHook('page:finish')

    expect(onShown).toHaveBeenCalledOnce()
  })
})
