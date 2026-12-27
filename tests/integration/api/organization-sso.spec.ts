import { and, eq, like } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationRole } from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  PRODUCTION_ORIGIN,
  createAuthHarness,
  insertAuthUser,
  mergeCookies,
} from '../../setup/helpers/auth-harness'
import { createCompanyIdp } from '../../setup/helpers/company-idp'
import type { AuthHarness } from '../../setup/helpers/auth-harness'
import type { CompanyIdp, CompanyPerson } from '../../setup/helpers/company-idp'

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: vi.fn() }),
}))

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordSignupActivation: vi.fn(async () => {}),
  resolveSignupUtm: vi.fn(async () => null),
}))

const PASSWORD = 'Password123!'
const DAY_IN_MS = 24 * 60 * 60 * 1000
const COMPANY_PAGE = '/signin/company'
const SECURITY_PAGE = '/profile/security'
const NEW_CHAT = '/chats/new'

interface Person {
  id: number
  email: string
  cookie: string
}

describe('sign-in through the identity provider of a company', () => {
  let harness: AuthHarness
  let idps: CompanyIdp[]
  let previousCi: string | undefined

  function db() {
    return harness.testDb.db
  }

  /**
   * Many sign-ins in one test would reach the rate limits. The state of a
   * started sign-in is in the same store and must stay.
   */
  function forgetRateLimits(): void {
    for (const key of harness.kv.values.keys()) {
      if (key.includes('rate-limit')) {
        harness.kv.values.delete(key)
      }
    }
  }

  /** Everybody has organizations, also people without an account. */
  async function openFeature(rolloutBps = 10_000): Promise<void> {
    await db().insert(schema.featureFlagRules).values({
      flag: 'organizations', enabled: true, rolloutBps, salt: 'salt',
    })
  }

  async function createOrganization(
    slug: string,
    values: Partial<typeof schema.organizations.$inferInsert> = {},
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug, slug, ...values }).returning()

    return organization!.id
  }

  async function addDomain(
    organizationId: number,
    domain: string,
    provenAt: Date | null = new Date(),
  ): Promise<void> {
    await db().insert(schema.organizationDomains).values({
      organizationId,
      domain,
      token: `token-${organizationId}-${domain}`,
      joinMode: 'approval',
      verifiedAt: provenAt,
      provenAt,
      checkedAt: provenAt,
    })
  }

  async function saveProvider(
    organizationId: number,
    idp: CompanyIdp,
  ): Promise<void> {
    const { discoverCompanyProvider } = await import(
      '~~/server/utils/organizations/sso-discovery'
    )
    const { saveCompanyProvider } = await import(
      '~~/server/utils/organizations/sso-store'
    )

    await saveCompanyProvider(
      db(),
      organizationId,
      await discoverCompanyProvider({
        issuer: idp.issuer,
        clientId: idp.clientId,
        clientSecret: idp.clientSecret,
      }),
    )
  }

  async function addIdp(
    options: Parameters<typeof createCompanyIdp>[0],
  ): Promise<CompanyIdp> {
    const idp = await createCompanyIdp(options)

    idps.push(idp)

    return idp
  }

  async function setUpCompany(
    slug = 'acme',
    options: Partial<Parameters<typeof createCompanyIdp>[0]> = {},
  ): Promise<{ organizationId: number, idp: CompanyIdp }> {
    const organizationId = await createOrganization(slug)
    const idp = await addIdp({
      issuer: `https://id.${slug}.example`, ...options,
    })

    await addDomain(organizationId, `${slug}.example`)
    await saveProvider(organizationId, idp)

    return { organizationId, idp }
  }

  async function createPerson(
    email: string,
    options: { emailVerified?: boolean, hasSession?: boolean } = {},
  ): Promise<Person> {
    const { useServerAuth } = await import('~~/server/utils/auth')
    const context = await useServerAuth().$context
    const user = await insertAuthUser(db(), {
      name: 'Person', email, emailVerified: true,
    })
    const id = Number(user.id)

    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: await context.password.hash(PASSWORD),
    })

    const response = await harness.request('/api/auth/sign-in/email', {
      body: { email, password: PASSWORD },
    })

    expect(response.status).toBe(200)

    if (options.emailVerified === false) {
      await db().update(schema.users).set({ emailVerified: false })
        .where(eq(schema.users.id, id))
    }

    forgetRateLimits()

    return {
      id,
      email,
      cookie: mergeCookies('', response).split('; ')
        .filter(part => !part.includes('session_data'))
        .join('; '),
    }
  }

  async function addMember(
    organizationId: number,
    userId: number,
    role: OrganizationRole = 'member',
  ): Promise<void> {
    await db().insert(schema.organizationMembers).values({
      organizationId, userId, role,
    })
  }

  async function start(
    body: Record<string, unknown>,
    cookie = '',
  ): Promise<{ status: number, url: string, code?: string, cookie: string }> {
    forgetRateLimits()

    const response = await harness.request('/api/auth/sign-in/sso', {
      body, cookie,
    })
    const payload = await response.json() as { url?: string, code?: string }

    return {
      status: response.status,
      url: payload.url ?? '',
      code: payload.code,
      cookie: mergeCookies(cookie, response),
    }
  }

  async function finish(
    path: string,
    cookie: string,
  ): Promise<{ location: string, cookie: string, isSignedIn: boolean }> {
    forgetRateLimits()

    const response = await harness.request(path, { cookie })
    const location = response.headers.get('location') ?? ''

    expect(response.status, await response.clone().text()).toBe(302)

    return {
      location,
      cookie: mergeCookies(cookie, response),
      isSignedIn: response.headers.getSetCookie()
        .some(value => /session_token=[^;]/.test(value)),
    }
  }

  async function signIn(
    idp: CompanyIdp,
    person: CompanyPerson,
    options: { typedEmail?: string, cookie?: string } = {},
  ) {
    const started = await start(
      options.cookie ? {} : { email: options.typedEmail ?? person.email },
      options.cookie,
    )

    expect(started, started.code).toMatchObject({ status: 200 })

    return await finish(idp.approve(started.url, person), started.cookie)
  }

  async function usersWith(email: string) {
    return await db().select().from(schema.users)
      .where(eq(schema.users.email, email))
  }

  async function companyLinks() {
    return await db().select().from(schema.accounts)
      .where(like(schema.accounts.providerId, 'org-%'))
  }

  async function roleOf(organizationId: number, userId: number) {
    const [member] = await db().select().from(schema.organizationMembers)
      .where(and(
        eq(schema.organizationMembers.organizationId, organizationId),
        eq(schema.organizationMembers.userId, userId),
      ))

    return member?.role
  }

  const ada = { sub: 'ada-1', email: 'ada@acme.example', name: 'Ada' }

  beforeEach(async () => {
    vi.resetModules()
    previousCi = process.env.CI
    process.env.CI = ''
    idps = []
    harness = await createAuthHarness({
      async outbound(request) {
        for (const idp of idps) {
          const answer = await idp.answer(request.clone())

          if (answer) {
            return answer
          }
        }

        return null
      },
    })

    const config = useRuntimeConfig() as unknown as Record<string, unknown>

    config.featuresRolloutEnabled = 'true'
    config.adminEmails = ''
  })

  afterEach(() => {
    harness.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('a new person', () => {
    it('gets an account, the membership and the space', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()
      const result = await signIn(idp, ada)

      expect(result).toMatchObject({ location: NEW_CHAT, isSignedIn: true })

      const [user] = await usersWith(ada.email)
      const [session] = await db().select().from(schema.sessions)
      const [link] = await companyLinks()

      expect(user).toMatchObject({
        name: 'Ada', emailVerified: true, lastLoginMethod: 'company',
      })
      expect(await roleOf(organizationId, user!.id)).toBe('member')
      expect(session).toMatchObject({
        userId: user!.id, activeOrganizationId: String(organizationId),
      })
      expect(link).toMatchObject({
        providerId: `org-${organizationId}`,
        accountId: 'ada-1',
        userId: user!.id,
        accessToken: null,
        refreshToken: null,
        idToken: null,
      })
      expect(globalThis.sendTemplateEmail).not.toHaveBeenCalled()
    })

    it('signs in again with the same account', async () => {
      await openFeature()

      const { idp } = await setUpCompany()

      await signIn(idp, ada)

      expect(await signIn(idp, ada))
        .toMatchObject({ location: NEW_CHAT, isSignedIn: true })
      expect(await usersWith(ada.email)).toHaveLength(1)
      expect(await companyLinks()).toMatchObject([{ idToken: null }])
    })

    it('is refused while organizations are not open to everyone', async () => {
      const { idp } = await setUpCompany()

      expect(await signIn(idp, ada)).toMatchObject({
        location: `${COMPANY_PAGE}?error=company_sign_in_unavailable`
          + '&error_description=company_sign_in_unavailable',
        isSignedIn: false,
      })

      await openFeature(9_999)

      expect((await signIn(idp, ada)).location)
        .toContain('error=company_sign_in_unavailable')
      expect(await usersWith(ada.email)).toHaveLength(0)
    })

    it('needs a free seat', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()

      await db().update(schema.organizations).set({ seats: 0 })
        .where(eq(schema.organizations.id, organizationId))

      expect((await signIn(idp, ada)).location)
        .toContain('error=company_no_seats')
      expect(await usersWith(ada.email)).toHaveLength(0)
    })

    it('accepts an open invitation instead of joining', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()
      const owner = await createPerson('owner@acme.example')

      await addMember(organizationId, owner.id, 'owner')

      const [invitation] = await db()
        .insert(schema.organizationInvitations).values({
          organizationId,
          email: ada.email,
          role: 'admin',
          status: 'pending',
          expiresAt: new Date(Date.now() + DAY_IN_MS),
          inviterId: owner.id,
        }).returning()

      expect((await signIn(idp, ada)).location)
        .toBe(`/organizations/invitations/${invitation!.id}`)

      const [user] = await usersWith(ada.email)

      expect(await roleOf(organizationId, user!.id)).toBeUndefined()
      expect((await signIn(idp, ada)).isSignedIn).toBe(true)
    })

    it('works when only userinfo has the address', async () => {
      await openFeature()

      const { idp } = await setUpCompany('acme', { hasFullIdToken: false })

      expect((await signIn(idp, ada)).isSignedIn).toBe(true)
    })
  })

  describe('a person who has an account already', () => {
    it('is never linked by the company alone', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()
      const person = await createPerson(ada.email)

      await addMember(organizationId, person.id)

      const result = await signIn(idp, ada)

      expect(result.location).toContain('error=company_account_exists')
      expect(result.isSignedIn).toBe(false)
      expect(await companyLinks()).toHaveLength(0)
    })

    it('is not linked while the address is not confirmed', async () => {
      await openFeature()

      const { idp } = await setUpCompany()

      await createPerson(ada.email, { emailVerified: false })

      const result = await signIn(idp, ada)

      expect(result).toMatchObject({
        location: `${COMPANY_PAGE}?error=account+not+linked`,
        isSignedIn: false,
      })
      expect(await companyLinks()).toHaveLength(0)
    })

    it('connects from the account and then signs in', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()
      const person = await createPerson(ada.email)
      const linked = await signIn(idp, ada, { cookie: person.cookie })

      expect(linked.location).toBe(`${SECURITY_PAGE}?linked=company`)
      expect(await companyLinks()).toMatchObject([{ userId: person.id }])
      expect(await roleOf(organizationId, person.id)).toBe('member')
      expect(globalThis.sendTemplateEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ada.email,
          props: expect.objectContaining({
            body: expect.stringContaining('Company account'),
          }),
        }),
      )

      const result = await signIn(idp, ada)

      expect(result).toMatchObject({ location: NEW_CHAT, isSignedIn: true })
      expect(await usersWith(ada.email)).toMatchObject([{ id: person.id }])
    })

    it('connects only the same address', async () => {
      await openFeature()

      const { idp } = await setUpCompany()
      const person = await createPerson(ada.email)

      await createPerson('bob@acme.example')

      for (const email of ['bob@acme.example', 'new@acme.example']) {
        const result = await signIn(
          idp,
          { sub: email, email },
          { cookie: person.cookie },
        )

        expect(result.location).toContain(`${SECURITY_PAGE}?error=`)
        expect(result.location).toContain('company_address_differs')
        expect(result.isSignedIn).toBe(false)
      }

      expect(await companyLinks()).toHaveLength(0)
      expect(await usersWith('new@acme.example')).toHaveLength(0)
    })

    it('connects only while the person is still signed in', async () => {
      await openFeature()

      const { idp } = await setUpCompany()
      const person = await createPerson(ada.email)
      const started = await start({}, person.cookie)

      const signedOut = await harness.request('/api/auth/sign-out', {
        body: {}, cookie: person.cookie,
      })

      expect(signedOut.status).toBe(200)

      const result = await finish(
        idp.approve(started.url, ada),
        started.cookie,
      )

      expect(result.location).toContain('company_account_exists')
      expect(await companyLinks()).toHaveLength(0)
    })

    it('needs a confirmed address and the feature', async () => {
      const { idp } = await setUpCompany()
      const person = await createPerson(ada.email)

      expect((await signIn(idp, ada, { cookie: person.cookie })).location)
        .toContain('company_sign_in_unavailable')

      await openFeature()
      await db().update(schema.users).set({ emailVerified: false })
      harness.kv.values.clear()

      expect(await start({}, person.cookie))
        .toMatchObject({ status: 403, code: 'company_sign_in_unavailable' })
    })

    it('cannot come back after a removal without an invitation', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()
      const person = await createPerson(ada.email)

      await db().insert(schema.organizationJoinRequests).values({
        organizationId, userId: person.id, status: 'removed',
      })

      expect((await signIn(idp, ada, { cookie: person.cookie })).location)
        .toContain('company_access_ended')
      expect(await companyLinks()).toHaveLength(0)
    })
  })

  describe('the end of a link', () => {
    async function createLinkedMember() {
      await openFeature()

      const company = await setUpCompany()
      const owner = await createPerson('owner@acme.example')
      const person = await createPerson(ada.email)

      await addMember(company.organizationId, owner.id, 'owner')

      const { cookie } = await signIn(
        company.idp,
        ada,
        { cookie: person.cookie },
      )

      await db().update(schema.users).set({ twoFactorEnabled: true })
      await db().update(schema.sessions).set({ steppedUpAt: new Date() })
      forgetRateLimits()

      return { ...company, owner, person: { ...person, cookie } }
    }

    async function change(person: Person, path: string, body: unknown) {
      const cookie = person.cookie.split('; ')
        .filter(part => !part.includes('session_data')).join('; ')
      const response = await harness.request(`/api/auth/organization/${path}`, {
        body, cookie,
      })

      expect(response.status, await response.clone().text()).toBe(200)
    }

    it('comes with a removal', async () => {
      const { idp, organizationId, owner, person }
        = await createLinkedMember()
      const [member] = await db().select().from(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, person.id))

      await change(owner, 'remove-member', {
        organizationId: String(organizationId),
        memberIdOrEmail: String(member!.id),
      })

      expect(await companyLinks()).toHaveLength(0)
      expect((await signIn(idp, ada)).location)
        .toContain('company_access_ended')
    })

    it('comes when the person leaves, who can connect again', async () => {
      const { idp, organizationId, person } = await createLinkedMember()

      await change(person, 'leave', {
        organizationId: String(organizationId),
      })

      expect(await companyLinks()).toHaveLength(0)
      expect((await signIn(idp, ada)).location)
        .toContain('company_account_exists')
      expect((await signIn(idp, ada, { cookie: person.cookie })).location)
        .toBe(`${SECURITY_PAGE}?linked=company`)
    })

    it('comes with the organization', async () => {
      const { organizationId, owner } = await createLinkedMember()

      await change(owner, 'delete', {
        organizationId: String(organizationId),
      })

      expect(await companyLinks()).toHaveLength(0)
      expect(await db().select().from(schema.ssoProviders)).toHaveLength(0)
    })

    it('stops a link that outlived the membership', async () => {
      const { idp, person } = await createLinkedMember()

      await db().delete(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, person.id))

      const result = await signIn(idp, ada)

      expect(result.location).toContain('company_access_ended')
      expect(result.isSignedIn).toBe(false)
    })

    it('comes with another issuer, not with another client', async () => {
      const { idp, organizationId } = await createLinkedMember()

      await saveProvider(organizationId, { ...idp, clientSecret: 'other' })
      expect(await companyLinks()).toHaveLength(1)

      await saveProvider(
        organizationId,
        await addIdp({ issuer: 'https://other.example' }),
      )
      expect(await companyLinks()).toHaveLength(0)
    })

    it('is swept when the organization is gone', async () => {
      const { organizationId } = await createLinkedMember()
      const { deleteOrphanedCompanySignIn } = await import(
        '~~/server/utils/organizations/sso-store'
      )

      await deleteOrphanedCompanySignIn(db())
      expect(await companyLinks()).toHaveLength(1)

      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, organizationId))
      await deleteOrphanedCompanySignIn(db())

      expect(await companyLinks()).toHaveLength(0)
      expect(await db().select().from(schema.ssoProviders)).toHaveLength(0)
      expect(await db().select().from(schema.accounts)).toHaveLength(2)
    })
  })

  describe('one company and the people of another', () => {
    it('cannot create or sign in a person of the other one', async () => {
      await openFeature()

      const acme = await setUpCompany('acme')
      const evil = await setUpCompany('evil')
      const person = await createPerson(ada.email)

      await signIn(acme.idp, ada, { cookie: person.cookie })

      for (const [email, error] of [
        [ada.email, 'account+not+linked'],
        ['new@acme.example', 'company_address_not_allowed'],
      ] as const) {
        const result = await signIn(
          evil.idp,
          { sub: 'ada-1', email },
          { typedEmail: 'eve@evil.example' },
        )

        expect(result.location).toContain(error)
        expect(result.isSignedIn).toBe(false)
      }

      expect(await usersWith('new@acme.example')).toHaveLength(0)
      expect(await companyLinks()).toHaveLength(1)
    })

    it('cannot answer a sign-in of the other one', async () => {
      await openFeature()

      const acme = await setUpCompany('acme')
      const evil = await setUpCompany('evil')
      const started = await start({ email: ada.email })
      const answer = acme.idp.approve(started.url, ada).replace(
        `org-${acme.organizationId}`,
        `org-${evil.organizationId}`,
      )

      expect((await finish(answer, started.cookie))).toMatchObject({
        location: expect.stringContaining(`${COMPANY_PAGE}?error=`),
        isSignedIn: false,
      })
    })

    it('cannot use a subdomain, a parent or a free address', async () => {
      await openFeature()

      const { idp } = await setUpCompany()

      for (const email of [
        'ada@mail.acme.example',
        'ada@example',
        'ada@xacme.example',
        'ada@gmail.com',
        'ada@acme.example@gmail.com',
      ]) {
        const result = await signIn(
          idp,
          { sub: email, email },
          { typedEmail: ada.email },
        )

        expect(result.location, email)
          .toContain('company_address_not_allowed')
      }

      expect(await start({ email: 'ada@mail.acme.example' }))
        .toMatchObject({ status: 403 })
      expect(await db().select().from(schema.users)).toHaveLength(0)
    })
  })

  describe('what the provider must prove', () => {
    it('refuses an address that it calls unconfirmed', async () => {
      await openFeature()

      const { idp } = await setUpCompany()

      expect((await signIn(idp, { ...ada, email_verified: false })).location)
        .toContain('company_address_not_confirmed')
      expect((await signIn(idp, { ...ada, email_verified: true })).isSignedIn)
        .toBe(true)
    })

    it('refuses an endless id and cleans the name', async () => {
      await openFeature()

      const { idp } = await setUpCompany()

      expect((await signIn(idp, { ...ada, sub: 'a'.repeat(256) })).location)
        .toContain('company_sign_in_failed')
      expect(await usersWith(ada.email)).toHaveLength(0)

      await signIn(idp, { ...ada, name: 'Ada\u202E\nLace\u0000' })

      expect((await usersWith(ada.email))[0]?.name).toBe('Ada Lace')
    })

    it('asks Google for the company of the person', async () => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany('acme', {
        issuer: 'https://accounts.google.com',
      })
      const started = await start({ email: ada.email })

      expect(new URL(started.url).searchParams.get('hd')).toBe('acme.example')

      for (const claims of [
        { email_verified: true },
        { email_verified: true, hd: 'evil.example' },
        { hd: 'acme.example' },
      ]) {
        expect((await signIn(idp, { ...ada, ...claims })).location)
          .toContain('company_address_not_confirmed')
      }

      expect((await signIn(idp, {
        ...ada, email_verified: true, hd: 'acme.example',
      })).isSignedIn).toBe(true)

      const main = { ...ada, email_verified: true, hd: 'acme-group.example' }

      expect((await signIn(idp, main)).location)
        .toContain('company_address_not_confirmed')
      await addDomain(organizationId, 'acme-group.example')
      expect((await signIn(idp, main)).isSignedIn).toBe(true)
    })

    it.each([
      ['another issuer', { tokenIssuer: 'https://evil.example' }],
      ['another client', { tokenAudience: 'other-client' }],
      ['another person in userinfo', { userInfoSubject: 'bob' }],
      ['no answer', { isUserInfoDown: true }],
    ])('refuses %s', async (_name, faults) => {
      await openFeature()

      const { idp } = await setUpCompany()

      Object.assign(idp.faults, faults)

      const result = await signIn(idp, ada)

      expect(result.location).toContain(`${COMPANY_PAGE}?error=`)
      expect(result.isSignedIn).toBe(false)
      expect(await usersWith(ada.email)).toHaveLength(0)
    })

    it('refuses an answer in another browser or without a state', async () => {
      await openFeature()

      const { idp } = await setUpCompany()
      const started = await start({ email: ada.email })
      const answer = idp.approve(started.url, ada)

      for (const path of [answer, answer.replace(/&state=.*/, '')]) {
        expect(await finish(path, '')).toMatchObject({
          location: expect.stringContaining(`${COMPANY_PAGE}?error=`),
          isSignedIn: false,
        })
      }
    })
  })

  describe('changes while the person is at the provider', () => {
    it.each<[string, (organizationId: number) => Promise<unknown>]>([
      ['the domain is deleted', () => {
        return db().delete(schema.organizationDomains)
      }],
      ['the domain is not proven any more', () => {
        return db().update(schema.organizationDomains)
          .set({ provenAt: new Date(Date.now() - 4 * DAY_IN_MS) })
      }],
      ['the organization is suspended', () => {
        return db().update(schema.organizations)
          .set({ suspendedAt: new Date() })
      }],
      ['the provider is deleted', () => {
        return db().delete(schema.ssoProviders)
      }],
      ['the provider is another one', async (organizationId) => {
        await saveProvider(
          organizationId,
          await addIdp({ issuer: 'https://other.example' }),
        )
      }],
    ])('stop the sign-in: %s', async (_name, change) => {
      await openFeature()

      const { idp, organizationId } = await setUpCompany()
      const started = await start({ email: ada.email })
      const answer = idp.approve(started.url, ada)

      await change(organizationId)

      const result = await finish(answer, started.cookie)

      expect(result.location).toContain(`${COMPANY_PAGE}?error=`)
      expect(result.isSignedIn).toBe(false)
      expect(await usersWith(ada.email)).toHaveLength(0)
    })
  })

  describe('the start', () => {
    it('knows only companies with a working provider', async () => {
      await openFeature()

      const organizationId = await createOrganization('acme')

      await addDomain(organizationId, 'acme.example')

      expect(await start({ email: ada.email }))
        .toMatchObject({ status: 403, code: 'company_sign_in_unavailable' })

      await saveProvider(
        organizationId,
        await addIdp({ issuer: 'https://id.acme.example' }),
      )
      expect(await start({ email: 'ADA@Acme.example' }))
        .toMatchObject({ status: 200 })

      await db().update(schema.organizationDomains)
        .set({ provenAt: new Date(Date.now() - 4 * DAY_IN_MS) })
      expect(await start({ email: ada.email }))
        .toMatchObject({ status: 403, code: 'company_sign_in_unavailable' })
    })

    it('takes only an address and a page of Besidka', async () => {
      await openFeature()

      const { idp } = await setUpCompany()

      for (const extra of [
        { providerId: 'org-1' },
        { scopes: ['openid', 'admin'] },
        { additionalParams: { prompt: 'none' } },
        { errorCallbackURL: '/' },
        { email: 'not an address' },
        { oauth_query: 'client_id=evil&sig=wrong' },
      ]) {
        expect(await start({ email: ada.email, ...extra }))
          .toMatchObject({ status: 400 })
      }

      const started = await start({
        email: ada.email, callbackURL: '/organizations/join?x=1',
      })
      const url = new URL(started.url)

      expect(url.searchParams.get('redirect_uri'))
        .toBe(`${PRODUCTION_ORIGIN}/api/auth/sso/callback/org-1`)
      expect(url.searchParams.get('scope')).toBe('openid email profile')
      expect(url.searchParams.get('login_hint')).toBe(ada.email)
      expect((await finish(idp.approve(started.url, ada), started.cookie))
        .location).toBe('/organizations/join')
    })
  })

  describe('the plugin', () => {
    it('answers on its two endpoints only', async () => {
      const { createCompanySignInPlugin } = await import(
        '~~/server/utils/organizations/sso-plugin'
      )
      const plugin = createCompanySignInPlugin(db())

      expect(Object.keys(plugin.endpoints ?? {}))
        .toEqual(['signInSSO', 'callbackSSO'])
      expect(plugin.hooks).toBeUndefined()
      expect(plugin.init).toBeUndefined()

      for (const path of [
        'sso/register',
        'sso/update-provider',
        'sso/delete-provider',
        'sso/providers',
        'sso/callback',
        'sso/saml2/sp/metadata',
        'sso/saml2/sp/acs/org-1',
        'sso/request-domain-verification',
      ]) {
        const read = await harness.request(`/api/auth/${path}`)
        const write = await harness.request(`/api/auth/${path}`, { body: {} })

        expect([read.status, write.status], path).toEqual([404, 404])
      }
    })

    it('declares its routes like the package', async () => {
      const { sso } = await import('@better-auth/sso')
      const { createCompanySignInPlugin } = await import(
        '~~/server/utils/organizations/sso-plugin'
      )
      const real = sso().endpoints
      const { signInSSO, callbackSSO } = createCompanySignInPlugin(db())
        .endpoints!

      for (const [own, original] of [
        [signInSSO, real.signInSSO],
        [callbackSSO, real.callbackSSO],
      ] as const) {
        const { method, metadata, ...rest } = original.options

        expect(own?.path).toBe(original.path)
        expect(own?.options.method).toBe(method)
        expect(metadata).not.toHaveProperty('allowedMediaTypes')
        expect(metadata).not.toHaveProperty('SERVER_ONLY')
        expect(rest).not.toHaveProperty('disableBody')
        expect(rest).not.toHaveProperty('cloneRequest')
        expect(rest).not.toHaveProperty('requireRequest')
      }
    })

    it('saves the secret encrypted', async () => {
      await setUpCompany()

      const [row] = await db().select().from(schema.ssoProviders)

      expect(row).toMatchObject({
        issuer: 'https://id.acme.example', clientId: 'besidka-client',
      })
      expect(JSON.stringify(row)).not.toContain('besidka-secret')
    })
  })
})
