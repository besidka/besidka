import { describe, expect, it } from 'vitest'
import { CONNECTOR_SCOPE_MAX_LENGTH } from '#shared/utils/connectors-policy'
import {
  CONNECTOR_APP_FIELD_PATTERN,
  CONNECTOR_APP_SCOPES_PATTERN,
} from '#shared/utils/organization-connectors'
import {
  CONNECTOR_APP_SERVICES,
  buildSlackAppUrl,
  findConnectorAppService,
} from '~~/config/connector-apps'
import { findConnectorPreset } from '~~/config/connectors-catalog'
import { pickReadScopes } from '~~/server/utils/organizations/connector-app-discovery'

const REDIRECT_URL = 'https://besidka.com/api/v1/connectors/oauth/callback'

describe('services that take an app of an organization', () => {
  it('suggests only scopes that read, and that the form accepts', () => {
    for (const { suggestedScopes } of CONNECTOR_APP_SERVICES) {
      const scopes = suggestedScopes.join(' ')

      expect(pickReadScopes(suggestedScopes)).toEqual(suggestedScopes)
      expect(scopes.length).toBeLessThanOrEqual(CONNECTOR_SCOPE_MAX_LENGTH)
      expect(CONNECTOR_APP_SCOPES_PATTERN.test(scopes)).toBe(true)
    }
  })

  it('finds a service by the exact host', () => {
    expect(findConnectorAppService('mcp.slack.com')?.id).toBe('slack')
    expect(findConnectorAppService(
      new URL(findConnectorPreset('github')!.url).host,
    )?.id).toBe('github')
    expect(findConnectorAppService('slack.com')).toBeUndefined()
    expect(findConnectorAppService('mcp.slack.com.example')).toBeUndefined()
  })

  it('fills in the form of Slack with the address and the scopes', () => {
    const url = new URL(buildSlackAppUrl(REDIRECT_URL, ['channels:read']))

    expect(`${url.origin}${url.pathname}`).toBe('https://api.slack.com/apps')
    expect(JSON.parse(url.searchParams.get('manifest_json')!)).toEqual({
      display_information: { name: 'Besidka' },
      oauth_config: {
        redirect_urls: [REDIRECT_URL],
        scopes: { user: ['channels:read'] },
      },
      settings: { is_mcp_enabled: true },
    })
  })
})

describe('the scopes that a form suggests', () => {
  it('leaves out what writes and what says nothing', () => {
    expect(pickReadScopes([
      'read', 'write', 'files:read', 'files:readwrite', 'admin:read',
      'read:org', 'repo', 'openid', 'offline_access', 'notes.readonly',
      'read_write', 'https://example.com/auth/calendar.readonly',
    ])).toEqual([
      'read', 'files:read', 'read:org', 'openid', 'offline_access',
      'notes.readonly', 'https://example.com/auth/calendar.readonly',
    ])
  })
})

describe('what an owner or admin may type', () => {
  it('takes one word of printable characters', () => {
    expect(CONNECTOR_APP_FIELD_PATTERN.test('Iv23li-abc.DEF_1~')).toBe(true)

    for (const value of ['', 'a b', 'a\nb', 'клієнт']) {
      expect(CONNECTOR_APP_FIELD_PATTERN.test(value)).toBe(false)
    }
  })
})
