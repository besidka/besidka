import type { FaviconTheme } from '~/types/favicon.d'

const FAVICONS: Record<FaviconTheme, string> = {
  light: '/favicon.svg',
  dark: '/favicon-dark.svg',
}

/** The body of the logo in favicon-dark.svg, its only color but white. */
const FAVICON_BODY_COLOR = '#f8a6d3'

let faviconSource: Promise<string> | null = null

async function loadFaviconSource(): Promise<string> {
  try {
    faviconSource ??= $fetch<string>(FAVICONS.dark, { responseType: 'text' })

    return await faviconSource
  } catch (exception) {
    faviconSource = null

    throw exception
  }
}

/**
 * The tab icon. Without an accent it is one of the two files. An accent of a
 * color theme paints the body of the logo, and a failed load keeps the file.
 */
export const useThemeFavicon = () => {
  const favicon = shallowRef<string>(FAVICONS.light)
  let lastRequest = 0

  async function setFavicon(theme: FaviconTheme, accentColor?: string) {
    const request = lastRequest + 1

    lastRequest = request

    if (!accentColor) {
      favicon.value = FAVICONS[theme]

      return
    }

    let href: string

    try {
      const source = await loadFaviconSource()
      const image = source.replaceAll(FAVICON_BODY_COLOR, accentColor)

      href = `data:image/svg+xml,${encodeURIComponent(image)}`
    } catch {
      href = FAVICONS[theme]
    }

    if (request === lastRequest) {
      favicon.value = href
    }
  }

  return { favicon, setFavicon }
}
