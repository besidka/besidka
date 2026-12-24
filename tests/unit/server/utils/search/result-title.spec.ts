import { describe, expect, it } from 'vitest'
import {
  SEARCH_RESULT_TITLE_MAX_LENGTH,
  toSearchResultTitle,
} from '~~/server/utils/search/result-title'

describe('toSearchResultTitle', () => {
  it('keeps a normal title as it is', () => {
    const title = 'a'.repeat(SEARCH_RESULT_TITLE_MAX_LENGTH)

    expect(toSearchResultTitle(title)).toBe(title)
  })

  it('cuts a title that is a whole post', () => {
    const title = toSearchResultTitle(`Someone on X: "${'word '.repeat(80)}"`)

    expect(title.length).toBeLessThanOrEqual(SEARCH_RESULT_TITLE_MAX_LENGTH)
    expect(title.endsWith('word…')).toBe(true)
  })

  it('never cuts an emoji in half', () => {
    const title = toSearchResultTitle('😀'.repeat(200))

    expect(title).toBe(`${'😀'.repeat(SEARCH_RESULT_TITLE_MAX_LENGTH - 1)}…`)
  })
})
