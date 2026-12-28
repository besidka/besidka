#!/usr/bin/env node

/* eslint-disable no-console */

import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const workerDirectory = path.resolve(fileURLToPath(new URL('..', import.meta.url)))

export const MAIN_CSS_PATH = path.resolve(
  workerDirectory,
  '../../app/assets/css/main.css',
)

export const THEME_MODULE_PATH = path.join(
  workerDirectory,
  'src/design/theme.generated.ts',
)

export const PALETTE_MODULE_PATH = path.join(
  workerDirectory,
  'src/palette.generated.ts',
)

export const COLOR_THEMES_CSS_PATH = path.resolve(
  workerDirectory,
  '../../app/assets/css/color-themes.css',
)

export const COLOR_THEMES_MODULE_PATH = path.join(
  workerDirectory,
  'src/color-themes.generated.ts',
)

export const THEME_NAMES = ['light', 'dark']

export const PALETTE_TOKEN_NAMES = [
  '--color-base-100',
  '--color-base-200',
  '--color-base-300',
  '--color-base-content',
  '--color-accent',
  '--color-info',
  '--color-success',
  '--color-warning',
  '--color-error',
  '--radius-box',
]

export const CHART_TOKEN_NAMES = Array.from({ length: 8 }, (_, index) => {
  return `--color-chart-${index + 1}`
})

export const THEME_SETTINGS = ['name', 'default', 'prefersdark', 'color-scheme']

export const DAISYUI_TOKENS = [
  '--color-base-100',
  '--color-base-200',
  '--color-base-300',
  '--color-base-content',
  '--color-primary',
  '--color-primary-content',
  '--color-secondary',
  '--color-secondary-content',
  '--color-accent',
  '--color-accent-content',
  '--color-neutral',
  '--color-neutral-content',
  '--color-info',
  '--color-info-content',
  '--color-success',
  '--color-success-content',
  '--color-warning',
  '--color-warning-content',
  '--color-error',
  '--color-error-content',
  '--radius-selector',
  '--radius-field',
  '--radius-box',
  '--size-selector',
  '--size-field',
  '--border',
  '--depth',
  '--noise',
]

export const APP_ONLY_TOKENS = [
  '--color-accent-bg',
  '--color-accent-text',
  '--color-input-success',
  '--color-text',
  '--color-skeleton',
  '--color-skeleton-overlay',
  '--color-logo-eyes-bg',
  '--color-logo-disabled',
  '--color-page',
  '--color-page-dimmed',
  '--color-page-from',
  '--color-page-via',
  '--color-page-to',
  '--color-glow-inner',
  '--color-glow-middle',
  '--color-glow-outer',
  '--color-table-head',
  '--color-table-stripe',
  '--color-tooltip-raised',
  '--color-chart-1',
  '--color-chart-2',
  '--color-chart-3',
  '--color-chart-4',
  '--color-chart-5',
  '--color-chart-6',
  '--color-chart-7',
  '--color-chart-8',
]

/**
 * Artifact-only token values that replace the main.css ones. The app's
 * glass surfaces hide some pairs that fail on an artifact's plain base-100
 * page: dark primary and neutral equal the page color (stone-800), light
 * secondary is white on white, and dark neutral is one step off the page.
 * Every semantic pair must keep content at 4.5:1 and the fill at 3:1 against
 * base-100 (the contrast spec checks all of them). Dark primary is inverted
 * the way light works (a light fill with dark text), dark secondary is a
 * mid stone so it stays apart from the inverted primary, and neutral is
 * lifted to stone-500. The app theme stays as it is.
 */
export const ARTIFACT_THEME_OVERRIDES = {
  light: {
    '--color-secondary': 'var(--color-stone-500)',
    '--color-secondary-content': 'var(--color-white)',
  },
  dark: {
    '--color-primary': 'var(--color-stone-100)',
    '--color-primary-content': 'var(--color-stone-800)',
    '--color-secondary': 'var(--color-stone-400)',
    '--color-secondary-content': 'var(--color-stone-950)',
    '--color-neutral': 'var(--color-stone-500)',
    '--color-neutral-content': 'var(--color-white)',
  },
}

const THEME_BLOCK_START = '@plugin "daisyui/theme" {'

function readThemeBlocks(mainCss) {
  const blocks = []
  let searchFrom = 0

  while (true) {
    const start = mainCss.indexOf(THEME_BLOCK_START, searchFrom)

    if (start === -1) {
      return blocks
    }

    const bodyStart = start + THEME_BLOCK_START.length
    const end = mainCss.indexOf('}', bodyStart)

    if (end === -1) {
      throw new Error('Unclosed @plugin "daisyui/theme" block in main.css')
    }

    blocks.push(mainCss.slice(bodyStart, end))
    searchFrom = end + 1
  }
}

function parseDeclarations(body) {
  const declarations = new Map()

  for (const rawLine of body.split(';')) {
    const line = rawLine.replace(/\/\*[\s\S]*?\*\//g, '').trim()

    if (!line) {
      continue
    }

    const separator = line.indexOf(':')

    if (separator === -1) {
      throw new Error(`Cannot parse theme declaration "${line}"`)
    }

    declarations.set(
      line.slice(0, separator).trim(),
      line.slice(separator + 1).trim(),
    )
  }

  return declarations
}

/**
 * Reads the light and dark `@plugin "daisyui/theme"` blocks from the app's
 * main.css and keeps the daisyUI settings and tokens. Throws on a token the
 * runtime does not know, so a new token in main.css needs a decision here
 * (mirror it or list it as app-only) before the runtime builds again.
 * `ARTIFACT_THEME_OVERRIDES` then replaces the listed values.
 */
export function extractThemes(mainCss) {
  const themes = new Map()

  for (const body of readThemeBlocks(mainCss)) {
    const declarations = parseDeclarations(body)
    const name = declarations.get('name')?.replace(/^"|"$/g, '')

    if (!name || !THEME_NAMES.includes(name)) {
      continue
    }

    const kept = []
    const overrides = ARTIFACT_THEME_OVERRIDES[name] ?? {}

    for (const [property, value] of declarations) {
      const isKept = THEME_SETTINGS.includes(property)
        || DAISYUI_TOKENS.includes(property)

      if (isKept) {
        kept.push([property, overrides[property] ?? value])

        continue
      }

      if (!APP_ONLY_TOKENS.includes(property)) {
        throw new Error(`Unknown theme token ${property} in main.css theme "${name}". Add it to DAISYUI_TOKENS or APP_ONLY_TOKENS in workers/artifacts-runtime/scripts/theme.mjs.`)
      }
    }

    const missing = DAISYUI_TOKENS.filter((token) => {
      return !declarations.has(token)
    })

    if (missing.length > 0) {
      throw new Error(`Theme "${name}" in main.css lacks ${missing.join(', ')}`)
    }

    themes.set(name, kept)
  }

  for (const name of THEME_NAMES) {
    if (!themes.has(name)) {
      throw new Error(`main.css has no daisyUI theme named "${name}"`)
    }
  }

  return THEME_NAMES.map((name) => {
    return { name, declarations: themes.get(name) }
  })
}

export function renderThemeCss(themes) {
  return themes.map((theme) => {
    const lines = theme.declarations.map(([property, value]) => {
      return `  ${property}: ${value};`
    })

    return [THEME_BLOCK_START, ...lines, '}'].join('\n')
  }).join('\n\n')
}

export function createThemeModule(mainCss) {
  const css = renderThemeCss(extractThemes(mainCss))

  if (/[`\\]|\$\{/.test(css)) {
    throw new Error('The main.css theme contains a character that cannot go into a template literal')
  }

  return [
    '/**',
    ' * Generated by workers/artifacts-runtime/scripts/theme.mjs from',
    ' * app/assets/css/main.css. Do not edit; run `pnpm run artifacts:theme`.',
    ' */',
    `export const BESIDKA_THEME_CSS = \`${css}\``,
    '',
  ].join('\n')
}

export function readTailwindColors() {
  const require = createRequire(import.meta.url)
  const themeCss = readFileSync(require.resolve('tailwindcss/theme.css'), 'utf8')
  const colors = new Map()

  for (const match of themeCss.matchAll(/(--color-[a-z0-9-]+):\s*([^;]+);/g)) {
    colors.set(match[1], match[2].trim())
  }

  return colors
}

function resolveColor(token, value, tailwindColors) {
  if (typeof value !== 'string') {
    throw new Error(`The main.css theme has no ${token}`)
  }

  return value.replace(/var\((--color-[a-z0-9-]+)\)/g, (reference, name) => {
    if (PALETTE_TOKEN_NAMES.includes(name)) {
      return reference
    }

    const resolved = tailwindColors.get(name)

    if (!resolved) {
      throw new Error(`Tailwind has no color ${name}, referenced by ${token}`)
    }

    return resolveColor(token, resolved, tailwindColors)
  })
}

/**
 * The colors the block chrome and the shell need, resolved to the values
 * Tailwind gives the main.css theme tokens, so a Markdown, SVG or Mermaid
 * artifact (no Tailwind, no daisyUI) draws with the chat's stone palette
 * and an HTML artifact redeclares the values it already has. The chart
 * series that follow another token of the palette keep the reference.
 */
export function createPalette(mainCss, tailwindColors = readTailwindColors()) {
  const palette = {}

  for (const body of readThemeBlocks(mainCss)) {
    const declared = parseDeclarations(body)
    const name = declared.get('name')?.replace(/^"|"$/g, '')

    if (!THEME_NAMES.includes(name)) {
      continue
    }

    palette[name] = [...PALETTE_TOKEN_NAMES, ...CHART_TOKEN_NAMES]
      .map((token) => {
        return [token, resolveColor(token, declared.get(token), tailwindColors)]
      })
  }

  return palette
}

const COLOR_THEME_BLOCK = /\[data-(accent|neutral)="([a-z]+)"\]\[data-theme="(light|dark)"\] \{([^}]*)\}/g

/**
 * White on shade 500 of these grays is under 4.5:1. Light mode takes shade 600,
 * which is too close to the dark page, so dark mode keeps 500 with dark text.
 */
const GRAYS_WITH_BRIGHT_SHADE_500 = ['olive']

function convertOverride(value, gray, theme) {
  const converted = value.replace('--color-stone-', `--color-${gray}-`)

  if (!GRAYS_WITH_BRIGHT_SHADE_500.includes(gray)) {
    return converted
  }

  if (theme === 'light') {
    return converted.replace(`-${gray}-500`, `-${gray}-600`)
  }

  return value === 'var(--color-white)'
    ? `var(--color-${gray}-950)`
    : converted
}

/**
 * The accents and the grays of color-themes.css, only with the tokens that an
 * artifact has. The overrides above are written for stone, so each gray gets
 * them again with its own shades.
 */
export function createColorThemes(
  colorThemesCss,
  tailwindColors = readTailwindColors(),
) {
  const colorThemes = { accent: {}, neutral: {} }

  for (const [, kind, name, theme, body] of colorThemesCss
    .matchAll(COLOR_THEME_BLOCK)) {
    const kept = [...parseDeclarations(body)].filter(([token]) => {
      return DAISYUI_TOKENS.includes(token) || CHART_TOKEN_NAMES.includes(token)
    })
    const replaced = kind === 'neutral' ? ARTIFACT_THEME_OVERRIDES[theme] : {}
    const overrides = Object.entries(replaced).map(([token, value]) => {
      const converted = convertOverride(value, name, theme)

      return [token, resolveColor(token, converted, tailwindColors)]
    })

    colorThemes[kind][name] ??= {}
    colorThemes[kind][name][theme]
      = Object.fromEntries([...kept, ...overrides])
  }

  return colorThemes
}

export function createColorThemesModule(colorThemesCss, tailwindColors) {
  const colorThemes = createColorThemes(colorThemesCss, tailwindColors)
  const kinds = Object.entries(colorThemes).map(([kind, names]) => {
    const lines = Object.entries(names).flatMap(([name, themes]) => {
      return [
        `    ${name}: {`,
        ...THEME_NAMES.map((theme) => {
          const css = Object.entries(themes[theme]).map(([token, value]) => {
            return `${token}: ${value};`
          }).join(' ')

          return `      ${theme}: '${css}',`
        }),
        '    },',
      ]
    })

    return [`  ${kind}: {`, ...lines, '  },'].join('\n')
  })

  return [
    '/**',
    ' * Generated by workers/artifacts-runtime/scripts/theme.mjs from',
    ' * app/assets/css/color-themes.css. Do not edit; run',
    ' * `pnpm run artifacts:theme`.',
    ' */',
    'import type { Theme, ThemeColors } from \'@besidka/artifacts-protocol\'',
    '',
    'export const COLOR_THEME_DECLARATIONS: Record<',
    '  keyof ThemeColors,',
    '  Record<string, Record<Theme, string>>',
    '> = {',
    kinds.join('\n'),
    '}',
    '',
  ].join('\n')
}

export function createPaletteModule(mainCss, tailwindColors) {
  const palette = createPalette(mainCss, tailwindColors)
  const themeBlocks = THEME_NAMES.map((name) => {
    const lines = palette[name].map(([token, value]) => {
      return `    '${token}': '${value}',`
    })

    return [`  ${name}: {`, ...lines, '  },'].join('\n')
  })

  return [
    '/**',
    ' * Generated by workers/artifacts-runtime/scripts/theme.mjs from',
    ' * app/assets/css/main.css and tailwindcss/theme.css. Do not edit; run',
    ' * `pnpm run artifacts:theme`.',
    ' */',
    'import type { Theme } from \'@besidka/artifacts-protocol\'',
    '',
    'export const PALETTE_TOKENS: Record<Theme, Record<string, string>> = {',
    themeBlocks.join('\n'),
    '}',
    '',
  ].join('\n')
}

function main() {
  const mainCss = readFileSync(MAIN_CSS_PATH, 'utf8')

  writeFileSync(THEME_MODULE_PATH, createThemeModule(mainCss))
  writeFileSync(PALETTE_MODULE_PATH, createPaletteModule(mainCss))
  writeFileSync(
    COLOR_THEMES_MODULE_PATH,
    createColorThemesModule(readFileSync(COLOR_THEMES_CSS_PATH, 'utf8')),
  )
  console.log(`Wrote ${path.relative(process.cwd(), THEME_MODULE_PATH)}`)
  console.log(`Wrote ${path.relative(process.cwd(), PALETTE_MODULE_PATH)}`)
  console.log(`Wrote ${path.relative(process.cwd(), COLOR_THEMES_MODULE_PATH)}`)
}

const isEntryPoint = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntryPoint) {
  main()
}
