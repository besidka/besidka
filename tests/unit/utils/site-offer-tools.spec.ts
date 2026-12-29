import { describe, expect, it } from 'vitest'
import {
  ORGANIZATION_FEATURE_GROUPS,
} from '../../../shared/utils/organization-features'
import {
  OFFER_TOOL_KEYS,
  isOfferToolLocked,
  listOffOfferTools,
  listOfferToolSwitches,
  readOfferTools,
  withOffOfferReasoning,
} from '../../../shared/utils/site-offer-tools'

describe('tools of an offer', () => {
  it('starts without what costs extra or leaves the chat', () => {
    const tools = readOfferTools(null)

    expect(Object.keys(tools)).toEqual(OFFER_TOOL_KEYS)
    expect(OFFER_TOOL_KEYS.filter(key => tools[key]))
      .toEqual(['artifacts', 'documents', 'skills', 'memory'])
  })

  it.each([
    ['no object', 'on'],
    ['another value', { connectors: 'yes' }],
    ['an unknown switch', { 'gone': true, 'voice-chat': true }],
    ['a locked tool', { 'web-search': true, 'code-execution': true }],
  ])('reads %s as the start', (_name, saved) => {
    expect(readOfferTools(saved)).toEqual(readOfferTools(null))
  })

  it('keeps what an admin chose', () => {
    const off = listOffOfferTools(readOfferTools({
      connectors: true, artifacts: false,
    }))

    expect(off).toContain('artifacts')
    expect(off).not.toContain('connectors')
    expect(off).not.toContain('documents')
  })

  it('keeps a tool with its own price and Run code closed', () => {
    expect(OFFER_TOOL_KEYS.filter(isOfferToolLocked)).toEqual([
      'web-search', 'research', 'image-generation', 'code-execution',
    ])
  })

  it('names a switch as the page of an organization does', () => {
    for (const row of listOfferToolSwitches()) {
      const { description, key, lockedReason, title } = row
      const ownTitles: Partial<Record<typeof key, string>> = {
        'memory': 'Memory', 'code-execution': 'Run code',
      }

      expect(description).not.toMatch(/\bmembers?\b|organization/)
      expect(title).toBe(
        ownTitles[key] ?? ORGANIZATION_FEATURE_GROUPS[key].title,
      )
      expect(Boolean(lockedReason)).toBe(isOfferToolLocked(key))
    }
  })

  it('adds only the reasoning to what the space turned off', () => {
    const space = new Set(['web-search'] as const)

    expect([...withOffOfferReasoning(space, new Set(['high-reasoning']))])
      .toEqual(['web-search', 'high-reasoning'])
    expect(withOffOfferReasoning(space, new Set(['image-generation'])))
      .toBe(space)
    expect(withOffOfferReasoning(space)).toBe(space)
  })
})
