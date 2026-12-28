import type {
  AuthorizationServerMetadata,
} from '~~/server/utils/connectors/oauth-metadata'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import { CONNECTOR_SCOPE_MAX_LENGTH } from '#shared/utils/connectors-policy'
import { CONNECTOR_APP_SERVICES } from '~~/config/connector-apps'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { discoverConnectorAuth } from '~~/server/utils/connectors/oauth-metadata'
import {
  readListedGateway,
} from '~~/server/utils/organizations/connector-gateway'

/**
 * What a service says about its sign-in, for the form where an owner or admin
 * saves the app of the organization (BES-827).
 */

export interface ConnectorAppMetadata {
  issuer: string
  tokenEndpoint: string
  tokenEndpointAuthMethod: 'client_secret_post' | 'client_secret_basic'
}

export interface ConnectorAppDiscovery extends ConnectorAppMetadata {
  /** Read-only ones, for the form. */
  suggestedScopes: string[]
}

const READ_WORDS: ReadonlySet<string> = new Set([
  'read', 'readonly', 'view', 'viewer', 'list', 'search', 'history',
])
const IDENTITY_SCOPES: ReadonlySet<string> = new Set([
  'openid', 'profile', 'email', 'offline_access',
])
const WRITE_WORDS: ReadonlySet<string> = new Set([
  'write', 'admin', 'manage', 'delete', 'remove', 'create', 'update', 'edit',
  'modify', 'send', 'post', 'all', 'full', 'readwrite',
])

function findService(issuer: string) {
  return CONNECTOR_APP_SERVICES.find(service => service.issuer === issuer)
}

/** For a service that has a way to end a token and does not publish it. */
export function findAppRevocationEndpoint(issuer: string): string | null {
  return findService(issuer)?.revocationEndpoint ?? null
}

/**
 * Only scopes whose name says that they read. A name that says nothing is
 * left out, so the admin decides about it.
 */
export function pickReadScopes(supported: readonly string[]): string[] {
  return supported.filter((scope) => {
    const words = scope.toLowerCase().split(/[^a-z]+/)

    return IDENTITY_SCOPES.has(scope)
      || (words.some(word => READ_WORDS.has(word))
        && !words.some(word => WRITE_WORDS.has(word)))
  })
}

/**
 * RFC 8414 makes `client_secret_basic` the default of a server that lists
 * nothing. Null for a server that takes no secret.
 */
function chooseAuthMethod(
  metadata: AuthorizationServerMetadata,
): ConnectorAppMetadata['tokenEndpointAuthMethod'] | null {
  const methods = metadata.tokenEndpointAuthMethods

  if (!methods) {
    return findService(metadata.issuer)?.tokenEndpointAuthMethod
      === 'client_secret_post'
      ? 'client_secret_post'
      : 'client_secret_basic'
  }

  if (methods.includes('client_secret_post')) {
    return 'client_secret_post'
  }

  return methods.includes('client_secret_basic')
    ? 'client_secret_basic'
    : null
}

export async function discoverConnectorApp(
  db: ReturnType<typeof useDb>,
  connector: OrganizationConnectorRow,
  logger: LoggerLike,
): Promise<ConnectorAppDiscovery> {
  const discovery = await discoverConnectorAuth(
    await useDecryptText(connector.urlEncrypted),
    logger,
    { gateway: await readListedGateway(db, connector) },
  )

  if (discovery.authType !== 'oauth') {
    throw createConnectorError('CONNECTOR_ORGANIZATION_APP_UNSUPPORTED')
  }

  const { issuer, metadata, scopesSupported } = discovery.oauth
  const tokenEndpointAuthMethod = chooseAuthMethod(metadata)

  if (!tokenEndpointAuthMethod) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_APP_UNSUPPORTED')
  }

  const suggestedScopes = [
    ...findService(issuer)?.suggestedScopes ?? pickReadScopes(scopesSupported),
  ]

  return {
    issuer,
    tokenEndpoint: metadata.tokenEndpoint,
    tokenEndpointAuthMethod,
    suggestedScopes:
      suggestedScopes.join(' ').length > CONNECTOR_SCOPE_MAX_LENGTH
        ? []
        : suggestedScopes,
  }
}
