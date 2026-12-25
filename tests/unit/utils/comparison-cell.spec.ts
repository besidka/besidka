import { describe, expect, it } from 'vitest'
import {
  getComparisonDetails,
  parseComparisonCell,
} from '../../../app/utils/comparison-cell'

describe('parseComparisonCell', () => {
  it.each([
    ['yes', 'yes', ''],
    ['no', 'no', ''],
    ['Yes, in the mobile app', 'yes', 'In the mobile app'],
    ['No, left out of history', 'no', 'Left out of history'],
    ['Not listed by T3', 'unlisted', ''],
    ['Free', 'text', ''],
    ['Go $8, Plus $20', 'text', ''],
    ['Notebooks', 'text', ''],
  ])('reads "%s" as %s', (value, kind, detail) => {
    expect(parseComparisonCell(value)).toEqual({ kind, value, detail })
  })
})

describe('getComparisonDetails', () => {
  it('says a detail that several columns share once', () => {
    const cells = [
      'yes',
      'Yes, link only',
      'Yes, link only',
      'Yes, view-only',
    ].map(parseComparisonCell)

    expect(
      getComparisonDetails(['Besidka', 'ChatGPT', 'Gemini', 'Claude'], cells),
    ).toEqual([
      { columns: 'ChatGPT, Gemini', text: 'Link only' },
      { columns: 'Claude', text: 'View-only' },
    ])
  })
})
