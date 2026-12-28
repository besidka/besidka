import type { CssVariables } from '../../utils/diagram-theme-colors'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  COLOR_THEME_ACCENTS,
  COLOR_THEME_NEUTRALS,
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
} from '#shared/utils/color-themes'
import {
  buildColorThemes,
  COLOR_THEMES_FILE,
} from '../../../scripts/color-themes/build.mjs'
import {
  measureDistance,
  perceive,
} from '../../../scripts/color-themes/colors.mjs'
import {
  MAIN_SERIES_COUNT,
  SERIES_LIMITS,
} from '../../../scripts/color-themes/series.mjs'
import {
  oklabDistance,
  oklabToSrgb,
  paintOver,
  parseDeclarations,
  pixelContrast,
  resolveColor,
} from '../../utils/diagram-theme-colors'

type Mode = 'light' | 'dark'

const MODES: Mode[] = ['light', 'dark']
const STATUS_TOKENS = ['info', 'success', 'warning', 'error']
const generatedCss = readFileSync(COLOR_THEMES_FILE, 'utf8')
const mainCss = readFileSync('app/assets/css/main.css', 'utf8')
const palette = parseDeclarations(
  readFileSync('node_modules/tailwindcss/theme.css', 'utf8'),
)

function readBesidkaTokens(mode: Mode): CssVariables {
  const block = mainCss
    .split('@plugin "daisyui/theme" {')
    .find(part => part.trimStart().startsWith(`name: "${mode}"`))!

  return parseDeclarations(block.slice(0, block.indexOf('\n}')))
}

function readGeneratedTokens(
  attribute: 'accent' | 'neutral',
  name: string,
  mode: Mode,
): CssVariables {
  if (name === DEFAULT_COLOR_THEME[attribute]) {
    return {}
  }

  const opening = `[data-${attribute}="${name}"][data-theme="${mode}"] {`
  const [, block] = generatedCss.split(opening)

  expect(block, `${opening} is missing`).toBeDefined()

  return parseDeclarations(block!.slice(0, block!.indexOf('\n}')))
}

const besidkaTokens = {
  light: readBesidkaTokens('light'),
  dark: readBesidkaTokens('dark'),
}

function readTokens(
  accent: string,
  neutral: string,
  mode: Mode,
): CssVariables {
  return {
    ...palette,
    ...besidkaTokens[mode],
    ...readGeneratedTokens('accent', accent, mode),
    ...readGeneratedTokens('neutral', neutral, mode),
  }
}

/** Contrast of a text on the worst of the surfaces, from what CSS computes. */
function worstContrast(text: string, surfaces: string[], tokens: CssVariables) {
  return Math.min(...surfaces.map((surface) => {
    const [page = '', ...layers] = surface.split(' < ')
    const back = layers.reduce(
      (below, layer) => paintOver(resolveColor(layer, tokens), below),
      oklabToSrgb(resolveColor(page, tokens)),
    )

    return pixelContrast(paintOver(resolveColor(text, tokens), back), back)
  }))
}

function mix(color: string, percentage: number) {
  return `color-mix(in oklab, ${color} ${percentage}%, transparent)`
}

const PAGES = ['from', 'via', 'to'].map(stop => `var(--color-page-${stop})`)
const CARDS = {
  light: [
    'var(--color-base-100)',
    'var(--color-base-200)',
    ...PAGES.map(page => `${page} < ${mix('var(--color-white)', 50)}`),
  ],
  dark: [
    'var(--color-base-100)',
    'var(--color-base-200)',
    ...PAGES.map(page => `${page} < ${mix('var(--color-white)', 15)}`),
  ],
}
const ACCENT = 'var(--color-accent)'
const TEXT = 'var(--color-base-content)'

/**
 * The Besidka look in dark mode is a little under 4.5 here, and it stays as it
 * is. These limits only keep it from getting worse.
 */
const BESIDKA_DARK_LIMITS: Record<string, number> = {
  'accent text on a card': 4.15,
  'accent text on a tint': 4.25,
}

function findUnreadable(
  tokens: CssVariables,
  mode: Mode,
  exceptions: Record<string, number> = {},
): string[] {
  const cards = CARDS[mode]
  const tints = cards.map(card => `${card} < ${mix(ACCENT, 15)}`)
  const muted = mix(TEXT, mode === 'light' ? 60 : 75)
  const pairs: [string, string, string[], number][] = [
    ['text on an accent button', 'var(--color-accent-content)', [ACCENT], 4.5],
    ['accent text on a card', ACCENT, cards, 4.5],
    ['accent text on a tint', 'var(--color-accent-text)', tints, 4.5],
    ['large accent icon on the page', ACCENT, PAGES, 3],
    ['text on the page', TEXT, PAGES, 4.5],
    ['text on a card', TEXT, cards, 4.5],
    ['muted text on a solid card', muted, cards.slice(0, 2), 4.5],
    ['muted text on glass', muted, cards.slice(2), 4],
    ['table head', TEXT, ['var(--color-table-head)'], 4.5],
    [
      'primary button',
      'var(--color-primary-content)',
      ['var(--color-primary)'],
      4.5,
    ],
    [
      'secondary button',
      'var(--color-secondary-content)',
      ['var(--color-secondary)'],
      4.5,
    ],
  ]

  return pairs.flatMap(([name, text, surfaces, minimum]) => {
    const measured = worstContrast(text, surfaces, tokens)

    return measured >= (exceptions[name] ?? minimum) ? [] : [`${name}: ${measured.toFixed(2)}`]
  })
}

describe('color themes', () => {
  it('has an up to date CSS file: run pnpm run themes', () => {
    expect(generatedCss).toBe(buildColorThemes())
  })

  it('adds only a few kilobytes to the CSS', () => {
    expect(gzipSync(generatedCss).length).toBeLessThan(4.75 * 1024)
  })

  it('is imported by main.css', () => {
    expect(mainCss).toContain('@import "./color-themes.css";')
  })

  it('has twelve ready-made themes with Besidka first', () => {
    const pairs = COLOR_THEMES.map(({ accent, neutral }) => {
      return `${accent} ${neutral}`
    })

    expect(COLOR_THEMES).toHaveLength(12)
    expect(COLOR_THEMES[0]).toBe(DEFAULT_COLOR_THEME)
    expect(new Set(pairs).size).toBe(12)
    expect(new Set(COLOR_THEMES.map(({ id }) => id)).size).toBe(12)

    for (const { accent, neutral } of COLOR_THEMES) {
      expect(COLOR_THEME_ACCENTS).toContain(accent)
      expect(COLOR_THEME_NEUTRALS).toContain(neutral)
    }
  })

  it('offers no accent that looks like the delete button', () => {
    expect(COLOR_THEME_ACCENTS).not.toContain('red')
    expect(COLOR_THEME_ACCENTS).not.toContain('rose')

    const tooClose = COLOR_THEME_ACCENTS.filter((accent) => {
      const tokens = readTokens(accent, DEFAULT_COLOR_THEME.neutral, 'light')
      const [accentColor, errorColor] = ['accent', 'error'].map((name) => {
        return resolveColor(`var(--color-${name})`, tokens)
      })

      return oklabDistance(accentColor!, errorColor!) * 100 < 7
    })

    expect(tooClose).toEqual([])
  })

  it('leaves the Besidka theme and the status colors to main.css', () => {
    expect(generatedCss).not.toContain('"pink"')
    expect(generatedCss).not.toContain('"stone"')

    for (const status of STATUS_TOKENS) {
      expect(generatedCss).not.toContain(`--color-${status}`)
    }
  })

  it('changes only tokens that main.css has', () => {
    for (const mode of MODES) {
      const blocks = [
        ...COLOR_THEME_ACCENTS.map((name) => {
          return readGeneratedTokens('accent', name, mode)
        }),
        ...COLOR_THEME_NEUTRALS.map((name) => {
          return readGeneratedTokens('neutral', name, mode)
        }),
      ]
      const names = new Set(blocks.flatMap(block => Object.keys(block)))

      for (const name of names) {
        expect(besidkaTokens[mode]).toHaveProperty(name)
      }
    }
  })

  it.each([
    ['sky', 'gray', 'light', '--color-accent', 'var(--color-sky-500)'],
    ['neutral', 'neutral', 'light', '--color-accent', 'oklch(80% 0 none)'],
    ['indigo', 'slate', 'dark', '--color-page-via', '#6b5fa0'],
    ['blue', 'slate', 'dark', '--color-base-content', 'oklch(55% 0.04 257)'],
    ['sky', 'gray', 'light', '--color-accent', 'oklch(broken 0 0)'],
  ] as const)('reports a bad color: %s %s %s %s', (
    accent, neutral, mode, token, value,
  ) => {
    const tokens = readTokens(accent, neutral, mode)

    expect(findUnreadable(tokens, mode)).toEqual([])
    expect(findUnreadable({ ...tokens, [token]: value }, mode)).not.toEqual([])
  })

  describe.each(MODES)('in %s mode', (mode) => {
    it.each(COLOR_THEME_ACCENTS)('%s is readable with every gray', (accent) => {
      const exceptions = accent === DEFAULT_COLOR_THEME.accent && mode === 'dark'
        ? BESIDKA_DARK_LIMITS
        : {}
      const unreadable = COLOR_THEME_NEUTRALS.flatMap((neutral) => {
        const tokens = readTokens(accent, neutral, mode)

        return findUnreadable(tokens, mode, exceptions)
          .map(problem => `${neutral}, ${problem}`)
      })

      expect(unreadable).toEqual([])
    })

    it.each(COLOR_THEME_ACCENTS)('%s has eight distinct series', (accent) => {
      const tokens = readTokens(accent, DEFAULT_COLOR_THEME.neutral, mode)
      const series = Array.from({ length: 8 }, (_item, index) => {
        const { red, green, blue } = oklabToSrgb(
          resolveColor(`var(--color-chart-${index + 1})`, tokens),
        )

        return perceive([red, green, blue])
      })
      const tooClose = series.flatMap((color, index) => {
        return series.slice(0, index).flatMap((other, otherIndex) => {
          const isMain = index < MAIN_SERIES_COUNT
          const limit = SERIES_LIMITS[mode][isMain ? 'main' : 'all']
          const { normal, colorBlind } = measureDistance(color, other)

          return normal < limit.normal - 0.1
            || colorBlind < limit.colorBlind - 0.1
            ? [`${otherIndex + 1} and ${index + 1}`]
            : []
        })
      })

      expect(tooClose).toEqual([])
    })
  })
})
