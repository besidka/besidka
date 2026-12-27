import { describe, expect, it } from 'vitest'
import {
  buildOrganizationInvitationPath,
  buildOrganizationLogoPath,
  organizationSlugSchema,
  suggestOrganizationSlug,
} from '#shared/utils/organizations'
import {
  describeOrganizationSeats,
  getAssignableOrganizationRoles,
  getOrganizationSlugError,
} from '../../../app/utils/organizations'

/** From `tests/unit/server/routes/waf-blocked-paths.spec.ts`. */
const FIREWALL_WORDS = ['debug', 'login', 'uploads', 'php', 'aws']

describe('organization slugs', () => {
  it.each(['acme', 'north-wind-2', '42'])('accepts %s', (slug) => {
    expect(organizationSlugSchema.safeParse(slug).success).toBe(true)
    expect(getOrganizationSlugError(slug)).toBe('')
  })

  it.each([
    'a', 'Acme', 'north wind', '-acme', 'acme-', 'a--b', 'a/b', '..',
    'x'.repeat(200),
  ])('refuses %s with a reason', (slug) => {
    expect(getOrganizationSlugError(slug)).not.toBe('')
  })

  it.each(FIREWALL_WORDS)(
    'refuses a slug with "%s", which the firewall answers with 403',
    (word) => {
      expect(getOrganizationSlugError(`my-${word}-team`))
        .toContain('cannot contain')
    },
  )

  it.each(['new', 'invitations'])(
    'keeps "%s" for a page of the area',
    (slug) => {
      expect(getOrganizationSlugError(slug)).toContain('reserved')
    },
  )

  it('suggests a valid slug from a name, or nothing', () => {
    expect(suggestOrganizationSlug('Café Nord & Söhne'))
      .toBe('cafe-nord-sohne')
    expect(suggestOrganizationSlug('Київ')).toBe('')
    expect(getOrganizationSlugError(
      suggestOrganizationSlug(`${'long name '.repeat(20)}`),
    )).toBe('')
  })
})

describe('organization paths', () => {
  it('builds the paths of a logo and an invitation', () => {
    expect(buildOrganizationLogoPath('acme', 'a.png'))
      .toBe('/api/v1/organizations/acme/logo/a.png')
    expect(buildOrganizationInvitationPath('7'))
      .toBe('/organizations/invitations/7')
  })
})

describe('organization roles and seats', () => {
  it('lets only an owner give the owner role', () => {
    expect(getAssignableOrganizationRoles('owner'))
      .toEqual(['owner', 'admin', 'member'])
    expect(getAssignableOrganizationRoles('admin'))
      .toEqual(['admin', 'member'])
  })

  it('names the seats that open invitations hold', () => {
    expect(describeOrganizationSeats({
      total: 10, members: 3, openInvitations: 2, left: 5,
    })).toBe('3 of 10 seats used, 2 held by open invitations, 5 left')
    expect(describeOrganizationSeats({
      total: 10, members: 3, openInvitations: 0, left: 7,
    })).toBe('3 of 10 seats used, 7 left')
  })
})
