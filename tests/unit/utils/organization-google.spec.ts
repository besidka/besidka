import { describe, expect, it } from 'vitest'
import type { OrganizationGoogleSettings } from '#shared/utils/organization-google'
import {
  GOOGLE_TOOL_CATALOG,
} from '#shared/utils/google-tool-catalog'
import {
  ORGANIZATION_GOOGLE_TOOLS,
  getOrganizationGoogleCapabilities,
  getOrganizationGoogleToolRule,
  getUsableOrganizationGoogleServices,
  isOrganizationGoogleMode,
  readOrganizationGoogleToolRules,
  readOrganizationIdOfGoogleMode,
  toOrganizationGoogleMode,
} from '#shared/utils/organization-google'

const SEARCH = 'google__gmail_search'
const DRAFT = 'google__gmail_create_draft'

function settings(
  overrides: Partial<OrganizationGoogleSettings> = {},
): OrganizationGoogleSettings {
  return {
    services: { drive: true, gmail: true, calendar: true },
    toolRules: {},
    ...overrides,
  }
}

describe('organization Google', () => {
  it('names one organization in the mode, and reads nothing else', () => {
    expect(toOrganizationGoogleMode(12)).toBe('organization:12')
    expect(readOrganizationIdOfGoogleMode('organization:12')).toBe(12)

    for (const mode of [
      'besidka', 'byo', 'organization', 'organization:', 'organization:0',
      'organization:-1', 'organization:1x', ' organization:1',
      'organization:1\n', 'organization:01', null, undefined, 1,
    ]) {
      expect(isOrganizationGoogleMode(mode), String(mode)).toBe(false)
    }
  })

  it('has every tool that does not need Besidka\'s own Google app', () => {
    expect(ORGANIZATION_GOOGLE_TOOLS.map(({ name }) => name)).toEqual(
      GOOGLE_TOOL_CATALOG.filter(({ client }) => client === 'byo')
        .map(({ name }) => name),
    )
  })

  it('is off for an unknown tool, a service that is off, and the tools of the '
    + 'personal space', () => {
    const gmailOff = settings({
      services: { drive: true, gmail: false, calendar: true },
      toolRules: { [SEARCH]: 'allow' },
    })

    expect(getOrganizationGoogleToolRule(settings(), '')).toBe('off')
    expect(getOrganizationGoogleToolRule(settings(), 'google__drive_save_file'))
      .toBe('off')
    expect(getOrganizationGoogleToolRule(gmailOff, SEARCH)).toBe('off')
    expect(getOrganizationGoogleToolRule(settings(), SEARCH)).toBe('allow')
    expect(getOrganizationGoogleToolRule(
      settings({ toolRules: { [SEARCH]: 'ask' } }),
      SEARCH,
    )).toBe('ask')
  })

  it('drops saved rules it does not know', () => {
    expect(readOrganizationGoogleToolRules({
      [SEARCH]: 'off', [DRAFT]: 'maybe', other: 'off',
    })).toEqual({ [SEARCH]: 'off' })
    expect(readOrganizationGoogleToolRules(null)).toEqual({})
    expect(readOrganizationGoogleToolRules('off')).toEqual({})
  })

  it('asks only for what the tools that are on need', () => {
    const only = (service: 'drive' | 'gmail' | 'calendar') => ({
      drive: false, gmail: false, calendar: false, [service]: true,
    })

    expect(getOrganizationGoogleCapabilities(settings({
      services: only('gmail'), toolRules: { [DRAFT]: 'off' },
    }))).toEqual(['gmail-read'])
    expect(getOrganizationGoogleCapabilities(settings({
      services: only('calendar'),
    }))).toEqual(['calendar'])
    expect(getOrganizationGoogleCapabilities(settings({
      services: only('drive'),
    })).sort()).toEqual(['drive-read', 'drive-write'])
    expect(getOrganizationGoogleCapabilities(settings({
      services: { drive: false, gmail: false, calendar: false },
    }))).toEqual([])
  })

  it('counts a service with every tool off as off', () => {
    const toolRules = Object.fromEntries(ORGANIZATION_GOOGLE_TOOLS
      .filter(({ service }) => service === 'gmail')
      .map(({ name }) => [name, 'off' as const]))

    expect(getUsableOrganizationGoogleServices(settings({ toolRules })))
      .toEqual(['drive', 'calendar'])
  })
})
