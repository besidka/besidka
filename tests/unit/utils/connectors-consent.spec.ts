import { describe, expect, it } from 'vitest'
import {
  buildConnectorConsentNotice,
  buildConnectorConsentPath,
  formatConnectorNames,
  getFirstConnectorConsentItems,
} from '../../../shared/utils/connectors-consent'

const linear = { id: 'conn1', title: 'Linear' }
const notion = { id: 'conn2', title: 'Notion' }

function answer(id: string, consentConnectors: unknown) {
  return {
    id,
    parts: [{
      type: 'data-connectors-notice',
      data: { lines: [], consentConnectors },
    }],
  }
}

describe('connectors-consent', () => {
  it('joins up to three names and counts the rest', () => {
    expect(formatConnectorNames(['A'])).toBe('A')
    expect(formatConnectorNames(['A', 'B'])).toBe('A and B')
    expect(formatConnectorNames(['A', 'B', 'C'])).toBe('A, B and C')
    expect(formatConnectorNames(['A', 'B', 'C', 'D']))
      .toBe('A, B and 2 more connectors')
  })

  it('uses the singular for one connector and the plural for several', () => {
    expect(buildConnectorConsentNotice(['Linear']))
      .toBe('Linear needs your consent before the model can use it.')
    expect(buildConnectorConsentNotice(['Linear', 'Notion'])).toBe(
      'Linear and Notion need your consent before the model can use them.',
    )
  })

  it('opens the panel of one connector and the list for several', () => {
    expect(buildConnectorConsentPath(['conn1']))
      .toBe('/chats/connectors?connector=conn1')
    expect(buildConnectorConsentPath(['conn1', 'conn2']))
      .toBe('/chats/connectors')
  })

  it('names each connector only at the first answer that reports it', () => {
    const items = getFirstConnectorConsentItems([
      { id: 'user-1', parts: [{ type: 'text', text: 'Hi' }] },
      answer('answer-1', [linear]),
      answer('answer-2', [linear]),
      answer('answer-3', [linear, notion]),
    ])

    expect([...items.entries()]).toEqual([
      ['answer-1', [linear]],
      ['answer-3', [notion]],
    ])
  })

  it('ignores a malformed list', () => {
    const items = getFirstConnectorConsentItems([
      answer('answer-1', 'Linear'),
      answer('answer-2', [null, { id: 1, title: 'A' }, { id: 'x', title: ' ' }]),
    ])

    expect(items.size).toBe(0)
  })
})
