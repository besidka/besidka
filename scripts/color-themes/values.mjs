/**
 * The values of one accent and one gray in one mode (docs/color-themes.md,
 * section 4.2). The accent keeps one shade, 700 in light and 300 in dark mode,
 * and the page background moves until every text on it is readable. Only where
 * that is not enough the accent takes the next shade.
 */
import {
  COLOR_THEME_NEUTRALS,
  DEFAULT_COLOR_THEME,
} from '../../shared/utils/color-themes.ts'
import {
  WHITE,
  compositeOver,
  contrast,
  hexToRgb,
  measureDistance,
  oklchToRgb,
  perceive,
  readTailwindPalette,
  rgbToHex,
} from './colors.mjs'

export const MODES = ['light', 'dark']

const PALETTE = readTailwindPalette()

/** Lightness and chroma of the page in the Besidka theme. */
const PAGE = {
  light: {
    '--color-page': [0.943, 0.032],
    '--color-page-dimmed': [0.495, 0.077],
    '--color-page-from': [0.934, 0.036],
    '--color-page-via': [0.953, 0.025],
    '--color-page-to': [0.899, 0.061],
  },
  dark: {
    '--color-page': [0.33, 0.06],
    '--color-page-from': [0.29, 0.018],
    '--color-page-via': [0.344, 0.066],
    '--color-page-to': [0.306, 0.036],
  },
}
const STRONGEST_PAGE_CHROMA = { light: 0.061, dark: 0.066 }
const MAX_PAGE_SHIFT = { light: 0.05, dark: 0.09 }
const PAGE_SHIFT_STEP = 0.005
const ACCENT_SHADES = { light: [700, 800], dark: [300, 200] }

/** The accent of the Besidka theme is 8.9 away from the error color. */
const MIN_ERROR_DISTANCE = 7

/** Opacity of a glass card on the page, white in both modes. */
const GLASS_ALPHA = { light: 0.5, dark: 0.15 }
/** Opacity of the accent behind a selected row. */
const SELECTED_TINT = 0.15
const MUTED_ALPHAS = { light: [0.7, 0.6], dark: [0.85, 0.8] }

export function shadeOklch(name) {
  return PALETTE.get(name).oklch
}

export function shadeRgb(name) {
  return oklchToRgb(shadeOklch(name))
}

export function shadeCss(name) {
  return PALETTE.get(name).css
}

export function isGrayAccent(accent) {
  return COLOR_THEME_NEUTRALS.includes(accent)
}

export function neutralShades(neutral, mode) {
  const isLight = mode === 'light'

  return {
    '--color-base-100': isLight ? 'white' : `${neutral}-800`,
    '--color-base-200': isLight ? `${neutral}-100` : `${neutral}-900`,
    '--color-base-300': isLight ? `${neutral}-200` : `${neutral}-950`,
    '--color-base-content': isLight ? `${neutral}-950` : `${neutral}-100`,
    '--color-primary': `${neutral}-800`,
    '--color-primary-content': isLight ? 'white' : `${neutral}-100`,
    '--color-secondary': isLight ? 'white' : `${neutral}-100`,
    '--color-secondary-content': `${neutral}-800`,
    '--color-accent-content': isLight ? 'white' : `${neutral}-950`,
    '--color-neutral': `${neutral}-800`,
    '--color-neutral-content': isLight ? 'white' : `${neutral}-100`,
    '--color-text': isLight ? `${neutral}-950` : 'white',
    '--color-skeleton': isLight ? `${neutral}-300` : `${neutral}-400`,
    '--color-skeleton-overlay': isLight ? `${neutral}-200` : 'white',
    '--color-logo-eyes-bg': isLight ? 'white' : `${neutral}-700`,
    '--color-logo-disabled': `${neutral}-400`,
    ...(isLight ? {} : { '--color-tooltip-raised': `${neutral}-600` }),
  }
}

export function accentShades(accent, mode, shade) {
  const isGray = isGrayAccent(accent)
  const isLight = mode === 'light'

  return {
    '--color-accent': `${accent}-${shade}`,
    '--color-accent-bg': isLight
      ? `${accent}-400`
      : `${accent}-${isGray ? 700 : 950}`,
    '--color-accent-text': isLight
      ? `${accent}-${shade + 100}`
      : `${accent}-${shade - 100}`,
    '--color-glow-inner': `${accent}-200`,
    '--color-glow-middle': `${accent}-400`,
    '--color-glow-outer': `${accent}-500`,
    '--color-table-head': isLight
      ? `${accent}-${isGray ? 200 : 100}`
      : `${accent}-950`,
  }
}

function pageColors(accent, mode, shift) {
  const [, familyChroma, hue] = PALETTE.get(
    `${accent}-${mode === 'light' ? 200 : 900}`,
  ).oklch
  const entries = Object.entries(PAGE[mode]).map(([token, value]) => {
    const [lightness, pageChroma] = value
    const chroma = isGrayAccent(accent)
      ? Math.min(
        pageChroma,
        familyChroma * pageChroma
        / (STRONGEST_PAGE_CHROMA[mode] / (mode === 'light' ? 1.5 : 1)),
      )
      : pageChroma
    const isDimmed = token === '--color-page-dimmed'
    const change = mode === 'light'
      ? (1 - lightness) * 10
      : lightness / PAGE.dark['--color-page-via'][0]

    return [token, rgbToHex(oklchToRgb([
      lightness + (isDimmed ? 0 : shift * change),
      chroma,
      hue,
    ]))]
  })

  return Object.fromEntries(entries)
}

/** Contrast of every pair that a theme can break, on the colors in `rgb`. */
export function measureContrast(rgb, mode) {
  const pages = ['from', 'via', 'to'].map(stop => rgb[`--color-page-${stop}`])
  const cards = [
    rgb['--color-base-100'],
    rgb['--color-base-200'],
    ...pages.map(page => compositeOver(WHITE, GLASS_ALPHA[mode], page)),
  ]
  const worst = (front, backs, alpha = 1) => {
    return Math.min(...backs.map((back) => {
      return contrast(compositeOver(front, alpha, back), back)
    }))
  }
  const [mutedAlpha, faintAlpha] = MUTED_ALPHAS[mode]
  const accent = rgb['--color-accent']
  const text = rgb['--color-base-content']

  return {
    accentButtonText: contrast(rgb['--color-accent-content'], accent),
    accentOnCards: worst(accent, cards),
    accentOnPage: worst(accent, pages),
    accentTextOnTint: Math.min(...cards.map((card) => {
      return contrast(
        rgb['--color-accent-text'],
        compositeOver(accent, SELECTED_TINT, card),
      )
    })),
    textOnPage: worst(text, pages),
    mutedTextOnCards: worst(text, cards, mutedAlpha),
    faintTextOnCards: worst(text, cards, faintAlpha),
    tableHeadText: contrast(text, rgb['--color-table-head']),
    primaryButtonText: contrast(
      rgb['--color-neutral-content'],
      rgb['--color-neutral'],
    ),
  }
}

export function toRgb(shades) {
  return Object.fromEntries(Object.entries(shades).map(([token, value]) => {
    if (value === 'white') {
      return [token, WHITE]
    }

    return [token, value.startsWith('#') ? hexToRgb(value) : shadeRgb(value)]
  }))
}

function combine(accent, neutral, mode, shade, shift) {
  return toRgb({
    ...neutralShades(neutral, mode),
    ...accentShades(accent, mode, shade),
    ...pageColors(accent, mode, shift),
  })
}

export const REQUIRED_CONTRAST = {
  accentButtonText: 4.5,
  accentOnCards: 4.5,
  accentOnPage: 3,
  accentTextOnTint: 4.5,
  textOnPage: 4.5,
  mutedTextOnCards: 4.5,
  faintTextOnCards: 4.5,
  tableHeadText: 4.5,
  primaryButtonText: 4.5,
}

/**
 * Muted text on glass must read about as well as in the Besidka theme. Dark
 * mode asks for a little more, because its glass is the hardest surface.
 */
const MUTED_MARGIN = { light: 0.985, dark: 1.05 }
const BESIDKA_CONTRAST = Object.fromEntries(MODES.map((mode) => {
  const { accent, neutral } = DEFAULT_COLOR_THEME
  const shade = ACCENT_SHADES[mode][0]

  return [
    mode,
    measureContrast(combine(accent, neutral, mode, shade, 0), mode),
  ]
}))

function isReadable(rgb, mode) {
  const measured = measureContrast(rgb, mode)

  return Object.entries(REQUIRED_CONTRAST).every(([pair, minimum]) => {
    const isMuted = pair === 'mutedTextOnCards' || pair === 'faintTextOnCards'

    return measured[pair] >= (isMuted
      ? BESIDKA_CONTRAST[mode][pair] * MUTED_MARGIN[mode]
      : minimum)
  })
}

/**
 * Orange, red and rose 700 look like the delete button, so these accents take
 * the next shade.
 */
function isLikeError(accent, mode, shade) {
  const [accentColor, errorColor] = [`${accent}-${shade}`, 'red-700']
    .map(name => perceive(shadeRgb(name)))

  return mode === 'light'
    && measureDistance(accentColor, errorColor).normal < MIN_ERROR_DISTANCE
}

/** The first accent shade and page that are readable with every gray. */
export function solveAccent(accent, mode) {
  const direction = mode === 'light' ? 1 : -1
  const steps = Math.round(MAX_PAGE_SHIFT[mode] / PAGE_SHIFT_STEP)

  for (const shade of ACCENT_SHADES[mode]) {
    if (isLikeError(accent, mode, shade)) {
      continue
    }

    for (let step = 0; step <= steps; step++) {
      const shift = direction * step * PAGE_SHIFT_STEP
      const isSolved = COLOR_THEME_NEUTRALS.every((neutral) => {
        return isReadable(combine(accent, neutral, mode, shade, shift), mode)
      })

      if (isSolved) {
        return {
          ...accentShades(accent, mode, shade),
          ...pageColors(accent, mode, shift),
        }
      }
    }
  }

  throw new Error(`No readable ${mode} colors for the accent ${accent}`)
}
