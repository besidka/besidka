import { marked } from 'marked'
import { upgradeCodeBlocks } from '../kit/upgrade.ts'
import { setMarkup } from './inert.ts'
import type { Renderer } from './types.ts'

const LONG_CELL_LENGTH = 24

export function markdownToHtml(content: string): string {
  return marked.parse(content, { async: false, gfm: true })
}

/**
 * Puts every table in its own horizontal scroller, so a table wider than the
 * page scrolls and the page does not. Cells with long text are marked: the
 * shell gives them a readable minimum width, and lets a long URL break there
 * instead of stretching the column.
 */
function wrapTables(article: Element) {
  for (const cell of article.querySelectorAll('th, td')) {
    const text = cell.textContent?.trim() ?? ''

    cell.classList.toggle('besidka-long-cell', text.length > LONG_CELL_LENGTH)
  }

  for (const table of article.querySelectorAll('table')) {
    if (table.parentElement?.closest('table')) {
      continue
    }

    const scroller = document.createElement('div')

    scroller.className = 'besidka-table'
    table.replaceWith(scroller)
    scroller.append(table)
  }
}

export const renderMarkdown: Renderer = (payload, context) => {
  const article = document.createElement('article')

  article.className = 'besidka-markdown'
  setMarkup(article, markdownToHtml(payload.content))
  wrapTables(article)

  if (!context.partial) {
    upgradeCodeBlocks(article, { includeUnlabeled: true })
  }

  context.root.replaceChildren(article)
}
