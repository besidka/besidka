import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ALLOWED_COLORS,
  collectFixedColors,
  findDisallowedColors,
  findFixedColors,
} from '../../../scripts/fixed-colors.mjs'

function readThemeToken(theme: 'light' | 'dark', token: string) {
  const css = readFileSync('app/assets/css/main.css', 'utf8')
  const block = css
    .split('@plugin "daisyui/theme" {')
    .find(part => part.trimStart().startsWith(`name: "${theme}"`))

  return block?.match(new RegExp(`${token}: ([^;]+);`))?.[1]
}

describe('colors follow the color theme', () => {
  it('finds palette shades, hex values and color functions', () => {
    const source = `
<template>
  <p class="bg-pink-100 dark:text-stone-400/50 from-[#fce0ee]">A</p>
  <p class="text-accent bg-base-100/10 bg-[#fff] text-white">B</p>
</template>
<style>
.a { color: var(--color-pink-950); background: oklch(0.7 0.2 350) }
.b { color: rgb(0 0 0 / 0.5); border-color: #0000; mask: #000 }
</style>`

    expect(findFixedColors(source)).toEqual([
      'pink-100',
      'stone-400',
      '#fce0ee',
      'pink-950',
      'oklch(0.7 0.2 350)',
    ])
  })

  it('finds named colors and other color spaces in styles', () => {
    const source = `
.a { color: pink; background: color-mix(in oklab, hotpink 40%, transparent) }
.b { color: color(display-p3 1 0.5 0.8); fill: currentColor }`

    expect(findFixedColors(source)).toEqual([
      'pink', 'hotpink', 'color(display-p3 1 0.5 0.8)',
    ])
    expect(findFixedColors(`accent: 'pink', neutral: 'stone'`)).toEqual([])
  })

  it('does not take a file type or a text for a comment', () => {
    const source = `
<input accept="image/*" class="bg-pink-100">
<p>Both // <b class="text-pink-200">sides</b></p>
<style>/* pink-300 */ .a { width: 1px }</style>`

    expect(findFixedColors(source)).toEqual(['pink-100', 'pink-200'])
  })

  it('skips comments, issue numbers in them and the theme blocks', () => {
    const source = `
// Issue #275: the old pink-500 glow
/* #fde4f1 */
@plugin "daisyui/theme" {
  --color-page: #fde4f1;
}
const url = 'https://example.com/a#section'`

    expect(findFixedColors(source)).toEqual([])
  })

  it('has no fixed color outside the theme and the allowed list', () => {
    expect(
      findDisallowedColors(),
      'Use a theme token, or add a color that carries a meaning to '
      + 'ALLOWED_COLORS in scripts/fixed-colors.mjs (docs/color-themes.md)',
    ).toEqual([])
  })

  it('has no allowed color that is no longer used', () => {
    const collected = collectFixedColors() as Record<string, string[]>
    const unused = Object.entries(ALLOWED_COLORS)
      .flatMap(([file, { colors }]) => {
        return colors
          .filter(color => !collected[file]?.includes(color))
          .map(color => `${file}: ${color}`)
      })

    expect(unused).toEqual([])
  })

  it('repeats the page tokens in the browser bar colors', () => {
    const config = readFileSync('app/app.config.ts', 'utf8')

    expect(config).toContain(
      `light: '${readThemeToken('light', '--color-page')}'`,
    )
    expect(config).toContain(
      `lightForDark: '${readThemeToken('light', '--color-page-dimmed')}'`,
    )
    expect(config).toContain(
      `dark: '${readThemeToken('dark', '--color-page')}'`,
    )
  })
})
