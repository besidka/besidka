import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  COLOR_THEME_SCRIPT,
  COLOR_THEME_STORAGE_KEY,
} from '../../../app/utils/color-theme-script'

function runScript(): Record<string, string | undefined> {
  new Function(COLOR_THEME_SCRIPT)()

  return { ...document.documentElement.dataset }
}

function clearAttributes(): void {
  document.documentElement.removeAttribute('data-accent')
  document.documentElement.removeAttribute('data-neutral')
}

describe('color theme script', () => {
  beforeEach(() => {
    localStorage.clear()
    clearAttributes()
  })

  afterEach(clearAttributes)

  it('sets the colors from the copy in the browser', () => {
    localStorage.setItem(COLOR_THEME_STORAGE_KEY, 'sky gray')

    expect(runScript()).toMatchObject({ accent: 'sky', neutral: 'gray' })
  })

  it('leaves a page alone that the server made for a person', () => {
    localStorage.setItem(COLOR_THEME_STORAGE_KEY, 'sky gray')
    document.documentElement.dataset.accent = 'pink'

    expect(runScript()).toMatchObject({ accent: 'pink' })
    expect(document.documentElement.dataset.neutral).toBeUndefined()
  })

  it.each([null, '', 'sky', 'sky gray x', '"><img src=x>', 'SKY gray'])(
    'does nothing for the copy %j',
    (copy) => {
      if (copy !== null) {
        localStorage.setItem(COLOR_THEME_STORAGE_KEY, copy)
      }

      expect(runScript().accent).toBeUndefined()
    },
  )
})
