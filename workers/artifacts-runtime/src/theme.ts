import type { Theme, ThemeColors } from '@besidka/artifacts-protocol'
import { COLOR_THEME_DECLARATIONS } from './color-themes.generated.ts'
import { reportError } from './report.ts'

type ThemeListener = (theme: Theme) => void

const COLOR_STYLE_ID = 'besidka-color-theme'

const themeListeners = new Set<ThemeListener>()

let currentTheme: Theme = 'light'
let currentColors: ThemeColors | null = null

export function getTheme(): Theme {
  return currentTheme
}

function readDeclarations(kind: keyof ThemeColors, theme: Theme): string {
  const names = COLOR_THEME_DECLARATIONS[kind]
  const name = currentColors?.[kind] ?? ''

  return Object.hasOwn(names, name) ? names[name]![theme] : ''
}

/** What the host's color theme changes. Empty for the Besidka colors. */
export function getColorDeclarations(theme: Theme): string {
  return [
    readDeclarations('neutral', theme),
    readDeclarations('accent', theme),
  ].filter(Boolean).join(' ')
}

/**
 * Tailwind puts the daisyUI theme in the layer `base`. The same layer with a
 * stronger selector wins over it and still loses to the artifact's own styles.
 */
function applyColorsToDocument() {
  const light = getColorDeclarations('light')
  const current = document.getElementById(COLOR_STYLE_ID)

  if (!light || !document.head) {
    current?.remove()

    return
  }

  const style = current ?? document.createElement('style')
  const css = `@layer base {
:root[data-theme][data-theme='light'] { ${light} }
:root[data-theme][data-theme='dark'] { ${getColorDeclarations('dark')} }
}`

  if (style.textContent !== css) {
    style.textContent = css
  }

  if (!current) {
    style.id = COLOR_STYLE_ID
    document.head.append(style)
  }
}

export function applyThemeToDocument() {
  const root = document.documentElement

  if (!root) {
    return
  }

  root.dataset.theme = currentTheme
  root.style.colorScheme = currentTheme
  applyColorsToDocument()
}

function applyTheme() {
  applyThemeToDocument()

  for (const listener of themeListeners) {
    try {
      listener(currentTheme)
    } catch (exception) {
      reportError(exception)
    }
  }
}

export function setTheme(theme: Theme): boolean {
  if (theme === currentTheme) {
    applyThemeToDocument()

    return false
  }

  currentTheme = theme
  applyTheme()

  return true
}

export function setThemeColors(colors: ThemeColors | null): boolean {
  if (
    colors?.accent === currentColors?.accent
    && colors?.neutral === currentColors?.neutral
  ) {
    return false
  }

  currentColors = colors
  applyTheme()

  return true
}

export function onThemeChange(listener: ThemeListener): () => void {
  themeListeners.add(listener)

  return () => {
    themeListeners.delete(listener)
  }
}
