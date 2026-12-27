import { randomBytes } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { pkceChallengeOf } from './auth-harness'

export interface CompanyPerson {
  sub: string
  email?: string
  name?: string
  email_verified?: boolean
  hd?: string
}

interface CompanyIdpOptions {
  issuer: string
  clientId?: string
  clientSecret?: string
  /** False leaves the address out of the ID token, as Okta does. */
  hasFullIdToken?: boolean
  hasUserInfo?: boolean
}

interface IssuedGrant {
  person: CompanyPerson
  challenge: string
  redirectUri: string
}

export interface CompanyIdp {
  issuer: string
  clientId: string
  clientSecret: string
  /** Set one to make the provider misbehave. */
  faults: {
    tokenIssuer?: string
    tokenAudience?: string
    isUserInfoDown?: boolean
    userInfoSubject?: string
  }
  /** The person signs in at the provider. Returns where the browser goes. */
  approve: (authorizationUrl: string, person: CompanyPerson) => string
  answer: (request: Request) => Promise<Response | null>
}

/**
 * An OpenID Connect provider that checks the client, the redirect address and
 * PKCE the way a real one does, and signs real ID tokens.
 */
export async function createCompanyIdp(
  options: CompanyIdpOptions,
): Promise<CompanyIdp> {
  const { privateKey, publicKey } = await generateKeyPair('RS256', {
    extractable: true,
  })
  const kid = `key-${randomBytes(4).toString('hex')}`
  const publicJwk = {
    ...await exportJWK(publicKey), kid, alg: 'RS256', use: 'sig',
  }
  const grants = new Map<string, IssuedGrant>()
  const accessTokens = new Map<string, CompanyPerson>()
  const { issuer } = options
  const clientId = options.clientId ?? 'besidka-client'
  const clientSecret = options.clientSecret ?? 'besidka-secret'
  const faults: CompanyIdp['faults'] = {}
  const hasUserInfo = options.hasUserInfo !== false

  function json(body: unknown, status = 200): Response {
    return Response.json(body, { status })
  }

  function approve(address: string, person: CompanyPerson): string {
    const url = new URL(address)
    const redirectUri = url.searchParams.get('redirect_uri')!
    const code = randomBytes(12).toString('hex')

    if (
      `${url.origin}${url.pathname}` !== `${issuer}/authorize`
      || url.searchParams.get('client_id') !== clientId
      || url.searchParams.get('code_challenge_method') !== 'S256'
    ) {
      throw new Error(`Unexpected authorization request: ${address}`)
    }

    grants.set(code, {
      person,
      challenge: url.searchParams.get('code_challenge')!,
      redirectUri,
    })

    const callback = new URL(redirectUri)

    callback.searchParams.set('code', code)
    callback.searchParams.set('state', url.searchParams.get('state')!)

    return `${callback.pathname}${callback.search}`
  }

  async function answerToken(request: Request): Promise<Response> {
    const body = new URLSearchParams(await request.text())
    const grant = grants.get(body.get('code') ?? '')

    grants.delete(body.get('code') ?? '')

    if (
      !grant
      || body.get('client_id') !== clientId
      || body.get('client_secret') !== clientSecret
      || body.get('redirect_uri') !== grant.redirectUri
      || pkceChallengeOf(body.get('code_verifier') ?? '') !== grant.challenge
    ) {
      return json({ error: 'invalid_grant' }, 400)
    }

    const { person } = grant
    const accessToken = randomBytes(12).toString('hex')
    const claims = options.hasFullIdToken === false
      ? {}
      : { ...person }

    accessTokens.set(accessToken, person)

    return json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: await new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid })
        .setIssuer(faults.tokenIssuer ?? issuer)
        .setAudience(faults.tokenAudience ?? clientId)
        .setSubject(person.sub)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey),
    })
  }

  function answerUserInfo(request: Request): Response {
    const token = request.headers.get('authorization')?.slice(7) ?? ''
    const person = accessTokens.get(token)

    if (faults.isUserInfoDown) {
      throw new TypeError('The provider does not answer')
    }

    return person
      ? json({ ...person, sub: faults.userInfoSubject ?? person.sub })
      : json({ error: 'invalid_token' }, 401)
  }

  async function answer(request: Request): Promise<Response | null> {
    const address = request.url.split('?')[0]!

    if (!address.startsWith(`${issuer}/`)) {
      return null
    }

    switch (address.slice(issuer.length)) {
      case '/.well-known/openid-configuration':
        return json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/keys`,
          ...(hasUserInfo ? { userinfo_endpoint: `${issuer}/userinfo` } : {}),
          token_endpoint_auth_methods_supported: [
            'client_secret_basic', 'client_secret_post',
          ],
        })
      case '/token':
        return await answerToken(request)
      case '/keys':
        return json({ keys: [publicJwk] })
      case '/userinfo':
        return answerUserInfo(request)
      default:
        return null
    }
  }

  return { issuer, clientId, clientSecret, faults, approve, answer }
}
