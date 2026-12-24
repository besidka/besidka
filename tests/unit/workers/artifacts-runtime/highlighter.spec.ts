import { describe, expect, it } from 'vitest'
import darkTheme from 'shiki/themes/github-dark-high-contrast.mjs'
import { CODE_THEME_DARK_COLOR_REPLACEMENTS } from '../../../../app/utils/code-highlight'
import { DARK_COLOR_REPLACEMENTS } from '~~/workers/artifacts-runtime/src/code-theme'
import { highlightCode } from '~~/workers/artifacts-runtime/src/kit/highlighter'

const COMMENT_COLOR = '#bdc4cc'

function findCommentColor(): string | undefined {
  const rule = darkTheme.tokenColors?.find((entry) => {
    return [entry.scope].flat().includes('comment')
  })

  return rule?.settings.foreground
}

describe('dark code theme', () => {
  it('replaces the comment color that Shiki ships, in the chat and in artifacts', () => {
    expect(DARK_COLOR_REPLACEMENTS).toEqual(CODE_THEME_DARK_COLOR_REPLACEMENTS)
    expect(DARK_COLOR_REPLACEMENTS[findCommentColor()!]).toBe(COMMENT_COLOR)
  })

  it('renders comments in the lighter color', async () => {
    const html = await highlightCode('// note', 'typescript', 'dark')

    expect(html.toLowerCase()).toContain(`color:${COMMENT_COLOR}`)
  })
})

describe('Haml', () => {
  it('colors Ruby lines although no Ruby block loaded before', async () => {
    const html = await highlightCode('- items.each do |item|', 'haml', 'light')
    const colors = new Set(html.match(/(?<=<span style="color:)#\w+/g))

    expect(colors.size).toBeGreaterThan(1)
  })
})
