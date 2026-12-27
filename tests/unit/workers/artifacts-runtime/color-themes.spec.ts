import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLOR_THEME_ACCENTS,
  COLOR_THEME_NEUTRALS,
} from '#shared/utils/color-themes'
import {
  contrast,
  oklchToRgb,
  readTailwindPalette,
} from '~~/scripts/color-themes/colors.mjs'
import {
  COLOR_THEMES_CSS_PATH,
  COLOR_THEMES_MODULE_PATH,
  MAIN_CSS_PATH,
  createColorThemesModule,
  extractThemes,
} from '~~/workers/artifacts-runtime/scripts/theme.mjs'
import { COLOR_THEME_DECLARATIONS } from '~~/workers/artifacts-runtime/src/color-themes.generated'

const palette = readTailwindPalette()
const themes = extractThemes(readFileSync(MAIN_CSS_PATH, 'utf8'))

function readTokens(css: string): Record<string, string> {
  return Object.fromEntries(css.split(';').filter(Boolean).map((line) => {
    const [token, value] = line.split(/:\s/)

    return [token!.trim(), value!.trim()]
  }))
}

function toRgb(value: string): number[] {
  if (/^(?:#fff|var\(--color-white\))$/.test(value)) {
    return [1, 1, 1]
  }

  const name = /^var\(--color-([a-z]+-\d+)\)$/.exec(value)?.[1]
  const channels = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+|none)\)$/.exec(value)

  if (name) {
    return oklchToRgb(palette.get(name)!.oklch)
  }

  if (!channels) {
    throw new Error(`Cannot read the color ${value}`)
  }

  return oklchToRgb([
    Number(channels[1]) / 100,
    Number(channels[2]),
    Number(channels[3]) || 0,
  ])
}

describe('artifact colors of a color theme', () => {
  it('match color-themes.css: run pnpm run artifacts:theme', () => {
    expect(readFileSync(COLOR_THEMES_MODULE_PATH, 'utf8')).toBe(
      createColorThemesModule(readFileSync(COLOR_THEMES_CSS_PATH, 'utf8')),
    )
    expect(Object.keys(COLOR_THEME_DECLARATIONS.accent).sort())
      .toEqual(COLOR_THEME_ACCENTS.filter(name => name !== 'pink').sort())
    expect(Object.keys(COLOR_THEME_DECLARATIONS.neutral).sort())
      .toEqual(COLOR_THEME_NEUTRALS.filter(name => name !== 'stone').sort())
  })

  for (const { name: mode, declarations } of themes) {
    it(`keep every pair of ${mode} readable`, () => {
      const base = Object.fromEntries(declarations) as Record<string, string>
      const failures: string[] = []

      for (const neutral of COLOR_THEME_NEUTRALS) {
        for (const accent of COLOR_THEME_ACCENTS) {
          const theme = mode as 'light' | 'dark'
          const { accent: accents, neutral: neutrals }
            = COLOR_THEME_DECLARATIONS
          const tokens: Record<string, string> = {
            ...base,
            ...readTokens(neutrals[neutral]?.[theme] ?? ''),
            ...readTokens(accents[accent]?.[theme] ?? ''),
          }
          const measure = (first: string, second: string) => contrast(
            toRgb(tokens[`--color-${first}`]!),
            toRgb(tokens[`--color-${second}`]!),
          )

          for (const color of ['primary', 'secondary', 'accent', 'neutral']) {
            if (
              measure(color, `${color}-content`) < 4.5
              || measure(color, 'base-100') < 3
            ) {
              failures.push(`${accent} ${neutral} ${color}`)
            }
          }

          for (const surface of ['base-100', 'base-200', 'base-300']) {
            if (measure(surface, 'base-content') < 4.5) {
              failures.push(`${accent} ${neutral} ${surface}`)
            }
          }
        }
      }

      expect(failures.join(', ')).toBe('')
    })
  }
})
