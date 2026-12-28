import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const TOKENS: Record<string, string> = {
  '--color-page': '#e0f2fe',
  '--color-page-dimmed': '#446677',
  '--color-accent': 'oklch(50% 0.1 240)',
}

const mocks = vi.hoisted(() => ({
  head: vi.fn(),
  setFavicon: vi.fn(),
  observe: vi.fn(),
  repaintIosBar: vi.fn(),
}))

mockNuxtImport('useHead', () => mocks.head)
mockNuxtImport('repaintIosBar', () => mocks.repaintIosBar)
mockNuxtImport('useThemeFavicon', () => () => ({
  favicon: { value: '/favicon-dark.svg' },
  setFavicon: mocks.setFavicon,
}))

const root = document.documentElement
let reportChange: () => void = () => {}

class TestMutationObserver {
  constructor(callback: () => void) {
    reportChange = callback
  }

  observe = mocks.observe
}

const darkSystem = {
  matches: false,
  listener: null as (() => void) | null,
  addEventListener(_type: string, listener: () => void) {
    this.listener = listener
  },
}

async function runPlugin(): Promise<void> {
  const { default: plugin } = await import(
    '../../../app/plugins/13.browser-theme.client'
  )
  const { setup } = plugin as unknown as { setup: () => void }

  setup()
}

function readBarColor(): string | undefined {
  return mocks.head.mock.lastCall?.[0].meta[0].content()
}

describe('browser theme plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('MutationObserver', TestMutationObserver)
    darkSystem.matches = false
    root.dataset.theme = 'light'
    delete root.dataset.accent
    vi.spyOn(window, 'matchMedia')
      .mockReturnValue(darkSystem as unknown as MediaQueryList)

    for (const [token, value] of Object.entries(TOKENS)) {
      root.style.setProperty(token, value)
    }
  })

  it('shows the page color and the icon file of the mode', async () => {
    await runPlugin()

    expect(readBarColor()).toBe('#e0f2fe')
    expect(mocks.setFavicon).toHaveBeenLastCalledWith('light', undefined)

    root.dataset.accent = 'pink'
    reportChange()
    expect(mocks.setFavicon).toHaveBeenLastCalledWith('light', undefined)
    expect(mocks.repaintIosBar).not.toHaveBeenCalled()
  })

  it('replaces the icon links of nuxt.config.ts by their keys', async () => {
    await runPlugin()

    const config = readFileSync('nuxt.config.ts', 'utf8')
    const links = mocks.head.mock.lastCall![0].link

    expect(links).toHaveLength(3)

    for (const { key, rel, href } of links) {
      expect(config).toContain(`{ key: '${key}', rel: '${rel}'`)
      expect(href()).toBe('/favicon-dark.svg')
    }
  })

  it('follows a new color theme and a new mode without a reload', async () => {
    await runPlugin()

    expect(mocks.observe).toHaveBeenCalledWith(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-accent', 'data-neutral'],
    })

    root.style.setProperty('--color-page', '#ecfccb')
    root.dataset.accent = 'lime'
    reportChange()

    expect(readBarColor()).toBe('#ecfccb')
    expect(mocks.repaintIosBar).toHaveBeenCalledExactlyOnceWith('#ecfccb')
    expect(mocks.setFavicon)
      .toHaveBeenLastCalledWith('light', TOKENS['--color-accent'])

    root.dataset.theme = 'dark'
    reportChange()

    expect(mocks.setFavicon)
      .toHaveBeenLastCalledWith('dark', TOKENS['--color-accent'])
  })

  it('dims the bar of a light page on a dark system', async () => {
    await runPlugin()
    darkSystem.matches = true
    darkSystem.listener?.()

    expect(readBarColor()).toBe('#446677')

    root.dataset.theme = 'dark'
    reportChange()

    expect(readBarColor()).toBe('#e0f2fe')
  })
})
