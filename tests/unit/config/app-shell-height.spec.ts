import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function readSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

const SHELL_HEIGHT_CLASS = 'h-[max(100svh,100%)]'
const FORBIDDEN_SHELL_HEIGHT_CLASSES = [
  'h-svh',
  'h-dvh',
  'h-lvh',
  'h-screen',
  'h-full',
]

describe('app shell height', () => {
  it('sizes the shell with max(100svh, 100%) so it equals svh when svh is right and falls back to the layout viewport when WebKit leaves svh frozen too small after an out-of-scope round trip', () => {
    const appTemplate = readSource('app/app.vue')
    const shellClasses = /<div class="([^"]*\bside-panel-inset\b[^"]*)"/
      .exec(appTemplate)?.[1] ?? ''
    const classNames = shellClasses.split(/\s+/)

    expect(classNames).toContain(SHELL_HEIGHT_CLASS)
    FORBIDDEN_SHELL_HEIGHT_CLASSES.forEach((forbiddenClass) => {
      expect(classNames).not.toContain(forbiddenClass)
    })
  })

  it('gives #__nuxt a height of 100% so the percentage inside the shell height resolves against the layout viewport', () => {
    const stylesheet = readSource('app/assets/css/main.css')
    const rule = /#__nuxt\s*\{([^{}]*)\}/.exec(stylesheet)?.[1] ?? ''

    expect(rule).toMatch(/height:\s*100%/)
  })

  it('keeps the body off screen-height utilities that follow the large viewport', () => {
    const stylesheet = readSource('app/assets/css/main.css')
    const bodyRule = /\n\s*body\s*\{([^{}]*)\}/.exec(stylesheet)?.[1] ?? ''

    expect(bodyRule).not.toMatch(/\bh-screen\b/)
  })
})
