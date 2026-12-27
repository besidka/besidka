import { beforeEach, describe, expect, it, vi } from 'vitest'

const SOURCE = '<svg><path style="fill:#f8a6d3;"/><path fill="#fff"/></svg>'
const fetchMock = vi.fn()

async function createFavicon() {
  vi.resetModules()

  const { useThemeFavicon } = await import('../../../app/composables/favicon')

  return useThemeFavicon()
}

function readIcons(): string[] {
  return [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')]
    .map(link => decodeURIComponent(link.getAttribute('href')!))
}

describe('useThemeFavicon', () => {
  beforeEach(() => {
    vi.stubGlobal('$fetch', fetchMock)
    fetchMock.mockReset().mockResolvedValue(SOURCE)
    document.head.innerHTML = `
      <link rel="shortcut icon" href="/favicon.ico">
      <link rel="icon" href="/favicon.svg">
      <link rel="apple-touch-icon" href="/apple-touch-icon.png">`
  })

  it('shows the file of the mode without an accent', async () => {
    const { setFavicon } = await createFavicon()

    await setFavicon('dark')

    expect(readIcons()).toEqual(['/favicon-dark.svg', '/favicon-dark.svg'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('paints the logo and leaves the icon of the installed app', async () => {
    const { setFavicon } = await createFavicon()

    await setFavicon('light', 'oklch(50% 0.1 240)')
    await setFavicon('dark', 'oklch(80% 0.1 240)')

    expect(readIcons()[1]).toBe(
      'data:image/svg+xml,'
      + SOURCE.replace('#f8a6d3', 'oklch(80% 0.1 240)'),
    )
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(
      document.querySelector('link[rel="apple-touch-icon"]')
        ?.getAttribute('href'),
    ).toBe('/apple-touch-icon.png')
  })

  it('keeps the file when the icon cannot load', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))

    const { setFavicon } = await createFavicon()

    await setFavicon('light', 'oklch(50% 0.1 240)')

    expect(readIcons()).toEqual(['/favicon.svg', '/favicon.svg'])
  })

  it('shows the last choice when an earlier one loads later', async () => {
    let finish: (source: string) => void = () => {}

    fetchMock.mockReturnValue(new Promise((resolve) => {
      finish = resolve
    }))

    const { setFavicon } = await createFavicon()
    const first = setFavicon('light', 'oklch(50% 0.1 240)')

    await setFavicon('light')
    finish(SOURCE)
    await first

    expect(readIcons()).toEqual(['/favicon.svg', '/favicon.svg'])
  })
})
