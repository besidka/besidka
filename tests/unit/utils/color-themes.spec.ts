import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { describe, expect, it } from 'vitest'
import {
  getColorThemeName,
  resolveColorTheme,
} from '#shared/utils/color-themes'

const BESIDKA: ColorThemeChoice = { accent: 'pink', neutral: 'stone' }
const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
const FOREST: ColorThemeChoice = { accent: 'emerald', neutral: 'zinc' }

const withOwn = { colorTheme: SKY, hasOwnColorTheme: true }
const withOwnBesidka = { colorTheme: BESIDKA, hasOwnColorTheme: true }
const withoutOwn = { colorTheme: BESIDKA, hasOwnColorTheme: false }
const open = { colorTheme: FOREST, areMemberColorsAllowed: true }
const closed = { colorTheme: FOREST, areMemberColorsAllowed: false }

describe('which color theme wins', () => {
  it.each([
    ['own colors in the personal space', withOwn, null, SKY],
    ['Besidka in the personal space', withoutOwn, null, BESIDKA],
    ['own colors that the organization allows', withOwn, open, SKY],
    ['a picked Besidka theme is an own one', withOwnBesidka, open, BESIDKA],
    ['the organization without own colors', withoutOwn, open, FOREST],
    ['the organization that forbids own ones', withOwn, closed, FOREST],
  ])('%s', (_case, person, space, expected) => {
    expect(resolveColorTheme(person, space)).toEqual(expected)
  })

  it('has nothing for a visitor', () => {
    expect(resolveColorTheme(
      { colorTheme: null, hasOwnColorTheme: false },
      null,
    )).toBeNull()
  })

  it('names a ready-made theme, or the two colors of another pair', () => {
    expect(getColorThemeName(FOREST)).toBe('Forest')
    expect(getColorThemeName({ accent: 'teal', neutral: 'zinc' }))
      .toBe('Teal, Zinc')
  })
})
