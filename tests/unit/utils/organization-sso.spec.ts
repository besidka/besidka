import { describe, expect, it } from 'vitest'
import {
  COMPANY_SIGN_IN_ERRORS,
  buildCompanyCallbackPath,
  buildCompanyProviderId,
  companyProviderSchema,
  describeCompanySignInError,
  readCompanyOrganizationId,
  readCompanyProviderKind,
} from '../../../shared/utils/organization-sso'

describe('the provider of an organization', () => {
  it('has an id and a redirect address made from the organization', () => {
    expect(buildCompanyProviderId(12)).toBe('org-12')
    expect(buildCompanyCallbackPath(12)).toBe('/api/auth/sso/callback/org-12')
    expect(readCompanyOrganizationId('org-12')).toBe(12)
  })

  it.each([
    'google', 'credential', 'org-', 'org-0', 'org-012', 'org-1x', 'xorg-1',
    'org-1.5', 'org--1', 'ORG-1', 'org-1\n', 'org-9999999999999999',
  ])('reads no organization from %j', (providerId) => {
    expect(readCompanyOrganizationId(providerId)).toBeNull()
  })

  it.each([
    ['https://accounts.google.com', 'google'],
    ['https://accounts.google.com.evil.example', 'other'],
    ['https://login.microsoftonline.com/tenant/v2.0', 'microsoft'],
    ['https://acme.okta.com', 'okta'],
    ['https://acme.okta.com/oauth2/default', 'okta'],
    ['https://okta.com.evil.example', 'other'],
    ['https://id.acme.example', 'other'],
    ['nonsense', 'other'],
  ])('knows the service of %s', (issuer, kind) => {
    expect(readCompanyProviderKind(issuer)).toBe(kind)
  })

  it('takes trimmed values and nothing else', () => {
    const values = { issuer: ' a ', clientId: ' b ', clientSecret: ' c ' }

    expect(companyProviderSchema.parse(values))
      .toEqual({ issuer: 'a', clientId: 'b', clientSecret: 'c' })
    expect(companyProviderSchema.safeParse({ ...values, scopes: [] }).success)
      .toBe(false)
  })
})

describe('describeCompanySignInError', () => {
  it('has a text of its own for every code', () => {
    const titles = COMPANY_SIGN_IN_ERRORS.map((code) => {
      return describeCompanySignInError(code).title
    })

    expect(new Set(titles).size).toBe(COMPANY_SIGN_IN_ERRORS.length)
  })

  it('sends the owner of an existing account to it', () => {
    expect(describeCompanySignInError('account not linked'))
      .toEqual(describeCompanySignInError('company_account_exists'))
  })

  it.each(['<b>Call us</b>', 'constructor', 'state_mismatch'])(
    'never shows %s',
    (code) => {
      expect(describeCompanySignInError(code))
        .toEqual(describeCompanySignInError('company_sign_in_failed'))
    },
  )
})
