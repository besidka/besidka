import type { ConnectorTokenEndpointAuthMethod } from '#shared/utils/connectors-policy'

/**
 * Services where members sign in through an app that their organization
 * registered (BES-827), checked against their documentation on 2026-12-28.
 * Any other service with OAuth works too, with what its server publishes. See
 * "The organization's own app" in `docs/connectors.md`.
 */
export interface ConnectorAppService {
  id: 'slack' | 'github'
  title: string
  /** The address of its MCP server. */
  url: string
  /** What follows counts only for this authorization server. */
  issuer: string
  /** Nobody can sign in while the organization has no app. */
  isAppRequired: boolean
  /** Read-only ones. Empty when the app itself holds the permissions. */
  suggestedScopes: readonly string[]
  /** Only where the server does not publish it. */
  tokenEndpointAuthMethod?: ConnectorTokenEndpointAuthMethod
  /** Only where the server has one and does not publish it. */
  revocationEndpoint?: string
}

export const CONNECTOR_APP_SERVICES: readonly ConnectorAppService[] = [
  {
    id: 'slack',
    title: 'Slack',
    url: 'https://mcp.slack.com/mcp',
    issuer: 'https://mcp.slack.com',
    isAppRequired: true,
    suggestedScopes: [
      'search:read.public',
      'search:read.private',
      'search:read.im',
      'search:read.mpim',
      'search:read.files',
      'search:read.users',
      'channels:read',
      'channels:history',
      'groups:read',
      'groups:history',
      'im:read',
      'im:history',
      'mpim:read',
      'mpim:history',
      'canvases:read',
      'files:read',
      'reactions:read',
      'users:read',
    ],
    revocationEndpoint: 'https://slack.com/api/auth.revoke',
  },
  {
    id: 'github',
    title: 'GitHub',
    url: 'https://api.githubcopilot.com/mcp/',
    issuer: 'https://github.com/login/oauth',
    isAppRequired: false,
    suggestedScopes: [],
    tokenEndpointAuthMethod: 'client_secret_post',
  },
]

/** The service behind the host of a listed connector. */
export function findConnectorAppService(
  host: string,
): ConnectorAppService | undefined {
  return CONNECTOR_APP_SERVICES.find(({ url }) => new URL(url).host === host)
}

/** Opens the form of Slack for a new app, filled in. */
export function buildSlackAppUrl(
  redirectUrl: string,
  scopes: readonly string[],
): string {
  const url = new URL('https://api.slack.com/apps')

  url.searchParams.set('new_app', '1')
  url.searchParams.set('manifest_json', JSON.stringify({
    display_information: { name: 'Besidka' },
    oauth_config: {
      redirect_urls: [redirectUrl],
      scopes: { user: scopes },
    },
    settings: { is_mcp_enabled: true },
  }))

  return url.toString()
}
