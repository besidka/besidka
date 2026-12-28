// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createShell } from '~~/workers/artifacts-runtime/src/kit/chrome'
import {
  getColorDeclarations,
  onThemeChange,
  setTheme,
  setThemeColors,
} from '~~/workers/artifacts-runtime/src/theme'

const SKY = { accent: 'sky', neutral: 'slate' }
const STYLE_SELECTOR = '#besidka-color-theme'

describe('color theme from the host', () => {
  beforeEach(() => {
    setTheme('light')
    setThemeColors(null)
  })

  afterEach(() => setThemeColors(null))

  it('adds one style to the document and takes it away again', () => {
    expect(document.querySelector(STYLE_SELECTOR)).toBeNull()

    setThemeColors(SKY)

    const css = document.querySelector(STYLE_SELECTOR)?.textContent ?? ''

    expect(css).toMatch(/^@layer base \{/)
    expect(css).toContain(getColorDeclarations('light'))
    expect(css).toContain(getColorDeclarations('dark'))

    setThemeColors({ accent: 'lime', neutral: 'olive' })
    expect(document.querySelectorAll(STYLE_SELECTOR)).toHaveLength(1)

    setThemeColors({ accent: 'pink', neutral: 'stone' })
    expect(document.querySelector(STYLE_SELECTOR)).toBeNull()
  })

  it('ignores names that are not in the list', () => {
    setThemeColors({ accent: 'constructor', neutral: 'unknown' })

    expect(getColorDeclarations('dark')).toBe('')
    expect(document.querySelector(STYLE_SELECTOR)).toBeNull()
  })

  it('draws the code and diagram blocks again in the new colors', () => {
    const listener = vi.fn()
    const stop = onThemeChange(listener)
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const shell = createShell(root, 'Diagram')

    setThemeColors(SKY)
    setThemeColors({ ...SKY })
    expect(listener).toHaveBeenCalledOnce()

    shell.setTheme('dark')
    expect(shell.block.style.getPropertyValue('--color-base-100'))
      .toBe(/--color-base-100: ([^;]+);/.exec(getColorDeclarations('dark'))?.[1])

    setThemeColors(null)
    shell.setTheme('dark')
    expect(shell.block.style.cssText).toBe('')
    stop()
  })
})
