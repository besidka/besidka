import type { BetterAuthPlugin } from 'better-auth'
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
type Endpoint = NonNullable<BetterAuthPlugin['endpoints']>[string]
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
function withCompanyErrorPage(endpoint: EndpointHandler): EndpointHandler {
  return async function answer(...args: never[]): Promise<unknown> {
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

async function loadEndpoints(db: DbClient) {
  const { sso } = await import('@better-auth/sso')
  const { endpoints } = sso({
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

  return {
    signInSSO: endpoints.signInSSO,
    callbackSSO: withCompanyErrorPage(endpoints.callbackSSO),
  }
}

/**
 * The SSO plugin of Better Auth, cut down to what Besidka uses (BES-767): the
 * start and the answer of an OpenID Connect sign-in. Its other endpoints let
 * any signed-in person register a provider, and SAML is BES-768. Besidka's
 * own routes save the provider.
 *
 * The package brings SAML and XML libraries that would run at every start of
 * the Worker. So only the two routes are declared here, and the package loads
 * when a person uses one of them (`docs/worker-startup.md`, section 7).
 *
 * Never turn on `trustEmailVerified` (deprecated, it let a provider take over
 * accounts) and never use `resolveUser` or `guardProviderMutation`: they need
 * interactive transactions, which D1 does not have. `findCompanySignInProblem`
 * runs instead of them.
 */
export function createCompanySignInPlugin(db: DbClient): BetterAuthPlugin {
  let endpoints: Awaited<ReturnType<typeof loadEndpoints>> | null = null

  function lazyEndpoint(
    name: 'signInSSO' | 'callbackSSO',
    path: string,
    options: Endpoint['options'],
  ): Endpoint {
    async function answer(...args: never[]): Promise<unknown> {
      endpoints ??= await loadEndpoints(db)

      return await (endpoints[name] as EndpointHandler)(...args)
    }

    return Object.assign(answer, { path, options }) as unknown as Endpoint
  }

  return {
    id: 'sso',
    endpoints: {
      signInSSO: lazyEndpoint('signInSSO', '/sign-in/sso', {
        method: 'POST',
      }),
      callbackSSO: lazyEndpoint('callbackSSO', '/sso/callback/:providerId', {
        method: 'GET',
      }),
    },
    schema: {
      ssoProvider: {
        modelName: 'ssoProvider',
        fields: {
          providerId: { type: 'string', required: true, unique: true },
          // Better Auth refuses to start when it does not know a required
          // column.
          organizationId: { type: 'number', required: true },
          clientId: { type: 'string', required: true },
          issuer: { type: 'string', required: true },
          domain: { type: 'string', required: true },
          domainVerified: { type: 'boolean', required: true },
          oidcConfig: {
            type: 'string',
            required: true,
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
