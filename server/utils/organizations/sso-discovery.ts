import type { CompanyProviderInput } from '#shared/utils/organization-sso'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { createError } from 'evlog'
import { z } from 'zod'
import {
  COMPANY_ISSUER_MAX_LENGTH,
  readCompanyProviderKind,
} from '#shared/utils/organization-sso'
import { safeFetch } from '~~/server/utils/net/safe-fetch'
import { parseSafeOutboundUrl } from '~~/server/utils/net/safe-url'

/**
 * Reads and checks what an identity provider says about itself, once, when
 * an owner saves it (BES-767). Every address of it is saved, so the sign-in
 * itself never looks anything up and nobody can change the addresses later.
 */

const DISCOVERY_PATH = '/.well-known/openid-configuration'

/**
 * Providers where anybody can open an account. They do not belong to one
 * company, so none of them can vouch for its people. Google is not here: its
 * tokens name the company, and the gate asks for that.
 */
const PUBLIC_ISSUER_HOSTS = [
  'appleid.apple.com',
  'www.facebook.com',
  'www.linkedin.com',
  'gitlab.com',
  'slack.com',
  'id.twitch.tv',
  'api.login.yahoo.com',
  'www.paypal.com',
  'login.salesforce.com',
  'login.live.com',
  'accounts.spotify.com',
]
/** The older issuer of Microsoft. Its tokens are not made for this. */
const MICROSOFT_OLD_HOST = 'sts.windows.net'
const MICROSOFT_TENANT_PATH = /^\/[0-9a-f-]{36}\/v2\.0$/i
const MICROSOFT_PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'

/** No `offline_access`: Besidka never uses the tokens after the sign-in. */
const SCOPES = ['openid', 'email', 'profile']

const discoverySchema = z.object({
  issuer: z.string().max(COMPANY_ISSUER_MAX_LENGTH),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  jwks_uri: z.string(),
  userinfo_endpoint: z.string().optional(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
})

export interface CompanyOidcConfig {
  issuer: string
  clientId: string
  clientSecret: string
  pkce: true
  scopes: string[]
  discoveryEndpoint: string
  authorizationEndpoint: string
  tokenEndpoint: string
  tokenEndpointAuthentication: 'client_secret_post' | 'client_secret_basic'
  jwksEndpoint: string
  userInfoEndpoint?: string
}

function createIssuerError(why: string, fix?: string) {
  return createError({
    message: 'This issuer address does not work',
    status: 400,
    code: 'COMPANY_ISSUER_REFUSED',
    why,
    fix,
  })
}

function withoutTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function parseIssuer(input: string): URL {
  const address = withoutTrailingSlash(input.trim())
  const result = parseSafeOutboundUrl(address.endsWith(DISCOVERY_PATH)
    ? address.slice(0, -DISCOVERY_PATH.length)
    : address)

  if (!result.ok || result.url.search || result.url.hash) {
    throw createIssuerError(
      'It must be a public https address without a query.',
      'Copy the issuer from your identity provider.',
    )
  }

  return result.url
}

function assertCompanyIssuer(url: URL): void {
  if (PUBLIC_ISSUER_HOSTS.includes(url.hostname)) {
    throw createIssuerError(
      `Anybody can open an account at ${url.hostname}.`,
      'Use the identity provider that your company runs.',
    )
  }

  const isOldMicrosoftHost = url.hostname === MICROSOFT_OLD_HOST

  if (
    !isOldMicrosoftHost
    && readCompanyProviderKind(url.href) !== 'microsoft'
  ) {
    return
  }

  if (
    isOldMicrosoftHost
    || !MICROSOFT_TENANT_PATH.test(withoutTrailingSlash(url.pathname))
    || url.pathname.toLowerCase().includes(MICROSOFT_PERSONAL_TENANT)
  ) {
    throw createIssuerError(
      'The address must name the tenant of your company.',
      'Use https://login.microsoftonline.com/<tenant ID>/v2.0 with the '
      + 'Directory (tenant) ID from Microsoft Entra.',
    )
  }
}

async function readDiscoveryDocument(
  address: string,
  logger?: LoggerLike,
): Promise<z.infer<typeof discoverySchema>> {
  try {
    const response = await safeFetch(address, {
      purpose: 'oauth',
      headers: { accept: 'application/json' },
      logger,
    })

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)

      throw new TypeError(`Answered ${response.status}`)
    }

    return discoverySchema.parse(JSON.parse(await response.text()))
  } catch {
    throw createIssuerError(
      `Nothing useful was found at ${address}`,
      'Check the address. The identity provider must support OpenID Connect.',
    )
  }
}

function requireSafeEndpoint(value: string): string {
  const result = parseSafeOutboundUrl(value)

  if (!result.ok) {
    throw createIssuerError(
      'The identity provider names an address that Besidka cannot use.',
    )
  }

  return value
}

/**
 * Google and Microsoft put everything into the signed ID token. For them the
 * second request is left out: the `hd` claim must come from a signed token,
 * and Microsoft answers it from another service with other claims. Others,
 * such as Okta, leave the address out of the ID token.
 */
function pickUserInfoEndpoint(
  issuer: string,
  endpoint: string | undefined,
): { userInfoEndpoint?: string } {
  const kind = readCompanyProviderKind(issuer)

  if (!endpoint || kind === 'google' || kind === 'microsoft') {
    return {}
  }

  return { userInfoEndpoint: requireSafeEndpoint(endpoint) }
}

export async function discoverCompanyProvider(
  input: CompanyProviderInput,
  logger?: LoggerLike,
): Promise<CompanyOidcConfig> {
  const issuerUrl = parseIssuer(input.issuer)

  assertCompanyIssuer(issuerUrl)

  const requestedIssuer = withoutTrailingSlash(issuerUrl.href)
  const discoveryEndpoint = `${requestedIssuer}${DISCOVERY_PATH}`
  const document = await readDiscoveryDocument(discoveryEndpoint, logger)

  if (withoutTrailingSlash(document.issuer) !== requestedIssuer) {
    throw createIssuerError(
      'The identity provider calls itself by another address.',
      'Copy the issuer exactly as your identity provider shows it.',
    )
  }

  const methods = document.token_endpoint_auth_methods_supported

  return {
    issuer: document.issuer,
    clientId: input.clientId,
    clientSecret: input.clientSecret,
    pkce: true,
    scopes: SCOPES,
    discoveryEndpoint,
    authorizationEndpoint: requireSafeEndpoint(document.authorization_endpoint),
    tokenEndpoint: requireSafeEndpoint(document.token_endpoint),
    tokenEndpointAuthentication: methods?.includes('client_secret_post')
      ? 'client_secret_post'
      : 'client_secret_basic',
    jwksEndpoint: requireSafeEndpoint(document.jwks_uri),
    ...pickUserInfoEndpoint(document.issuer, document.userinfo_endpoint),
  }
}
