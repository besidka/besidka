import { describe, expect, it } from 'vitest'
import type { JoinableOrganization } from '#shared/types/organization-domains.d'
import {
  buildDomainRecordName,
  buildDomainRecordValue,
  normalizeDomainInput,
  readEmailDomain,
} from '#shared/utils/organization-domains'
import {
  describeJoinable,
  organizationDomainRules,
} from '../../../app/utils/organizations'

const joinable: JoinableOrganization = {
  organizationId: '1',
  organizationName: 'Acme',
  logoUrl: null,
  domain: 'acme.example',
  joinMode: 'approval',
  requestState: 'none',
}

describe('organization domains', () => {
  it.each([
    ['acme.example', 'acme.example'],
    ['  ACME.Example ', 'acme.example'],
    ['mail.acme.example', 'mail.acme.example'],
    ['xn--80ak6aa92e.example', 'xn--80ak6aa92e.example'],
    ['acme', null],
    ['', null],
    ['acme .example', null],
    ['-acme.example', null],
    ['192.168.0.1', null],
  ])('reads %j as %j', (input, expected) => {
    expect(normalizeDomainInput(input)).toBe(expected)
    expect(organizationDomainRules[0]!.validate(input))
      .toBe(expected !== null)
  })

  it.each([
    ['ann@acme.example', 'acme.example'],
    ['ann@evil.example@acme.example', null],
    ['"a@evil.example"@acme.example', null],
    ['ann@acme.example ', null],
    ['ann', null],
    ['ann@', null],
  ])('takes the domain of %j', (email, expected) => {
    expect(readEmailDomain(email)).toBe(expected)
  })

  it('names the DNS record', () => {
    expect(buildDomainRecordName('acme.example'))
      .toBe('_besidka.acme.example')
    expect(buildDomainRecordValue('abc'))
      .toBe('besidka-domain-verification=abc')
  })

  it.each([
    [{}, 'can ask to join'],
    [{ joinMode: 'join' as const }, 'can join'],
    [{ requestState: 'pending' as const }, 'waits for an owner or admin'],
    [{ requestState: 'declined' as const }, 'was declined'],
  ])('tells where a person stands: %j', (values, expected) => {
    expect(describeJoinable({ ...joinable, ...values })).toContain(expected)
  })
})
