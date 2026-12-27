import type { BetterAuthPlugin } from 'better-auth'
import { sso } from '@better-auth/sso'
import { APIError, getOAuthState, isAPIError } from 'better-auth/api'
import {
  COMPANY_SIGN_IN_PATH,
  readCompanyOrganizationId,
} from '#shared/utils/organization-sso'
import { useDecryptText } from '~~/server/utils/encryption'
import { resolveServerLogger } from '~~/server/utils/files/logger'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { getOrganizationRole } from '~~/server/utils/organizations/access'
import { joinBySignIn } from '~~/server/utils/organizations/join'

type DbClient = ReturnType<typeof useDb>
type EndpointHandler = (...args: never[]) => Promise<unknown>

const REDIRECT_STATUS = 302
const DEFAULT_ERROR_PATH = '/api/auth/error'
const URL_BASE = 'http://localhost'

function buildErrorLocation(path: string, code: string): string {
  const url = new URL(path, URL_BASE)

  url.searchParams.set('error', code)

  return `${url.pathname}${url.search}`
}

/** The page the person started from, else the company sign-in page. */
async function readErrorPath(): Promise<string> {
  const state = await getOAuthState()

  return typeof state?.errorURL === 'string' && state.errorURL.startsWith('/')
    ? state.errorURL
    : COMPANY_SIGN_IN_PATH
}

/**
 * The browser of the person opens this endpoint, so every failure must end on
 * a page of Besidka and never in JSON. The plugin sends some failures to the
 * error page of Better Auth, which knows nothing about company sign-in, and
 * throws others, such as a provider that does not answer.
 */
export function withCompanyErrorPage<Endpoint extends EndpointHandler>(
  endpoint: Endpoint,
): Endpoint {
  async function answer(...args: Parameters<Endpoint>): Promise<unknown> {
    try {
      return await endpoint(...args)
    } catch (exception) {
      if (
        !isAPIError(exception)
        || exception.statusCode !== REDIRECT_STATUS
      ) {
        resolveServerLogger().set({
          attributes: { companySignIn: exceptionSummary(exception) },
        })

        throw new APIError('FOUND', undefined, new Headers({
          location: buildErrorLocation(
            await readErrorPath(),
            'company_sign_in_failed',
          ),
        }))
      }

      const headers = new Headers(exception.headers)
      const location = new URL(headers.get('location') ?? '/', URL_BASE)

      if (location.pathname !== DEFAULT_ERROR_PATH) {
        throw exception
      }

      throw new APIError('FOUND', undefined, new Headers({
        location: buildErrorLocation(
          COMPANY_SIGN_IN_PATH,
          'company_sign_in_failed',
        ),
      }))
    }
  }

  return Object.assign(answer, endpoint) as unknown as Endpoint
}

/**
 * Makes a person a member after the company signed them in. The gate has
 * checked them a moment ago, so a refusal here means that something changed
 * in between. The person is then signed in to their own account and sees
 * nothing of the organization.
 */
async function addSignedInPerson(
  db: DbClient,
  providerId: string,
  user: { id: string | number, email: string },
): Promise<void> {
  const organizationId = readCompanyOrganizationId(providerId)
  const userId = Number(user.id)

  if (organizationId === null) {
    return
  }

  const isMember = await getOrganizationRole(db, userId, organizationId)
    !== null
  const hasJoined = !isMember && await joinBySignIn(
    db,
    { userId, email: user.email.toLowerCase() },
    organizationId,
  )

  resolveServerLogger().set({
    userId,
    attributes: {
      organization: {
        action: hasJoined ? 'join-by-sign-in' : 'company-sign-in',
        organizationId,
        isMember: isMember || hasJoined,
      },
    },
  })
}

/**
 * The SSO plugin of Better Auth, cut down to what Besidka uses (BES-767): the
 * start and the answer of an OpenID Connect sign-in. Its other endpoints let
 * any signed-in person register a provider, and SAML is BES-768. Besidka's
 * own routes save the provider.
 *
 * Never turn on `trustEmailVerified` (deprecated, it let a provider take over
 * accounts) and never use `resolveUser` or `guardProviderMutation`: they need
 * interactive transactions, which D1 does not have. `findCompanySignInProblem`
 * runs instead of them.
 */
export function createCompanySignInPlugin(db: DbClient): BetterAuthPlugin {
  const plugin = sso({
    domainVerification: { enabled: true },
    organizationProvisioning: { disabled: true },
    provisionUserOnEveryLogin: true,
    async provisionUser({ user, provider }) {
      await addSignedInPerson(db, provider.providerId, {
        id: user.id,
        email: user.email,
      })
    },
  })
  const { signInSSO, callbackSSO } = plugin.endpoints
  const { fields } = plugin.schema.ssoProvider

  return {
    id: plugin.id,
    version: plugin.version,
    endpoints: {
      signInSSO,
      callbackSSO: withCompanyErrorPage(callbackSSO),
    },
    schema: {
      ssoProvider: {
        modelName: 'ssoProvider',
        fields: {
          providerId: fields.providerId!,
          // Better Auth refuses to start when it does not know a required
          // column.
          organizationId: { type: 'number', required: true },
          clientId: { type: 'string', required: true },
          issuer: fields.issuer!,
          domain: fields.domain!,
          domainVerified: { type: 'boolean', required: true },
          oidcConfig: {
            ...fields.oidcConfig!,
            transform: {
              async output(value) {
                return typeof value === 'string'
                  ? await useDecryptText(value)
                  : value
              },
            },
          },
        },
      },
    },
  }
}
