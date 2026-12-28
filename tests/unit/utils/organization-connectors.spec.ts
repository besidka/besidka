import { describe, expect, it } from 'vitest'
import {
  ORGANIZATION_CONNECTOR_ACTIONS,
  ORGANIZATION_CONNECTOR_REFUSALS,
  getConnectorRefusalText,
  isHostUnder,
  normalizeBlockedHostInput,
} from '#shared/utils/organization-connectors'
import { describeConnectorEvent } from '../../../app/utils/organization-connectors'

const EVENT = {
  id: '1',
  subject: 'Notion',
  toolName: null,
  amount: null,
  memberName: null,
  actorName: 'Ann',
  createdAt: '2026-12-27T10:00:00.000Z',
}

describe('blocked hosts', () => {
  it.each([
    ['mcp.example.com', 'mcp.example.com'],
    [' MCP.Example.com. ', 'mcp.example.com'],
    ['https://mcp.example.com:8443/mcp?token=1', 'mcp.example.com'],
    ['http://mcp.example.com', null],
    ['localhost', null],
    ['10.0.0.1', null],
    ['two words.com', null],
    ['', null],
  ])('reads %j as %j', (input, host) => {
    expect(normalizeBlockedHostInput(input)).toBe(host)
  })

  it('covers subdomains, never a name that only ends the same', () => {
    expect(isHostUnder('example.com', 'example.com')).toBe(true)
    expect(isHostUnder('mcp.example.com', 'example.com')).toBe(true)
    expect(isHostUnder('badexample.com', 'example.com')).toBe(false)
    expect(isHostUnder('example.com', 'mcp.example.com')).toBe(false)
  })
})

it('has a text with the name for every refusal', () => {
  for (const refusal of ORGANIZATION_CONNECTOR_REFUSALS) {
    expect(getConnectorRefusalText(refusal, 'Acme')).toContain('Acme')
  }
})

describe('the history', () => {
  it('has a text for every action', () => {
    for (const action of ORGANIZATION_CONNECTOR_ACTIONS) {
      expect(describeConnectorEvent({ ...EVENT, action })).toMatch(/\S/)
    }
  })

  it.each([
    [{ action: 'tools-reviewed', amount: 4 }, 'Notion: 4 tools reviewed'],
    [{ action: 'tools-off', amount: 1 }, 'Notion: 1 tool turned off'],
    [
      { action: 'tools-ask', toolName: 'create_page', amount: 1 },
      'Notion: create_page set to always ask',
    ],
    [
      { action: 'person-removed', memberName: 'Bob' },
      'Notion: Bob removed',
    ],
    [
      { action: 'person-added', memberName: null },
      'Notion: a deleted account added',
    ],
  ] as const)('describes %j', (event, text) => {
    expect(describeConnectorEvent({ ...EVENT, ...event })).toBe(text)
  })
})
