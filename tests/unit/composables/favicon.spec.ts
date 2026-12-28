import { beforeEach, describe, expect, it, vi } from 'vitest'

const SOURCE = '<svg><path style="fill:#f8a6d3;"/><path fill="#fff"/></svg>'
const fetchMock = vi.fn()

async function createFavicon() {
  vi.resetModules()

  const { useThemeFavicon } = await import('../../../app/composables/favicon')

  return useThemeFavicon()
}

describe('useThemeFavicon', () => {
  beforeEach(() => {
    vi.stubGlobal('$fetch', fetchMock)
    fetchMock.mockReset().mockResolvedValue(SOURCE)
  })

  it('shows the file of the mode without an accent', async () => {
    const { favicon, setFavicon } = await createFavicon()

    await setFavicon('dark')

    expect(favicon.value).toBe('/favicon-dark.svg')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('paints the logo and loads the file once', async () => {
    const { favicon, setFavicon } = await createFavicon()

    await setFavicon('light', 'oklch(50% 0.1 240)')
    await setFavicon('dark', 'oklch(80% 0.1 240)')

    expect(decodeURIComponent(favicon.value)).toBe(
      'data:image/svg+xml,'
      + SOURCE.replace('#f8a6d3', 'oklch(80% 0.1 240)'),
    )
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('keeps the file when the icon cannot load', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))

    const { favicon, setFavicon } = await createFavicon()

    await setFavicon('light', 'oklch(50% 0.1 240)')

    expect(favicon.value).toBe('/favicon.svg')
  })

  it('shows the last choice when an earlier one loads later', async () => {
    let finish: (source: string) => void = () => {}

    fetchMock.mockReturnValue(new Promise((resolve) => {
      finish = resolve
    }))

    const { favicon, setFavicon } = await createFavicon()
    const first = setFavicon('light', 'oklch(50% 0.1 240)')

    await setFavicon('light')
    finish(SOURCE)
    await first

    expect(favicon.value).toBe('/favicon.svg')
  })
})
