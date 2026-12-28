import type { VueWrapper } from '@vue/test-utils'
import type {
  OrganizationDetail,
  OrganizationInvitationItem,
  OrganizationMemberItem,
} from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import DeleteCard from '../../../../app/components/Organization/DeleteCard.vue'
import HandOverCard from '../../../../app/components/Organization/HandOverCard.vue'
import InvitationsCard from '../../../../app/components/Organization/InvitationsCard.vue'
import InviteCard from '../../../../app/components/Organization/InviteCard.vue'
import LeaveCard from '../../../../app/components/Organization/LeaveCard.vue'
import MembersCard from '../../../../app/components/Organization/MembersCard.vue'

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  confirm: vi.fn(),
  exit: vi.fn(),
  lazyFetch: vi.fn(),
  announce: vi.fn(),
}))

mockNuxtImport('postOrganization', () => mocks.post)
mockNuxtImport('announceInvitation', () => mocks.announce)
mockNuxtImport('useOrganizationExit', () => () => mocks.exit)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  seats: { total: 10, members: 3, openInvitations: 0, left: 7 },
  telemetryHost: null,
}

function buildMember(
  id: string,
  role: OrganizationMemberItem['role'],
  isYou = false,
): OrganizationMemberItem {
  return {
    id,
    name: `Person ${id}`,
    email: `person-${id}@example.com`,
    role,
    joinedAt: '2026-12-26T00:00:00.000Z',
    isYou,
  }
}

const members = [
  buildMember('1', 'owner', true),
  buildMember('2', 'admin'),
  buildMember('3', 'owner'),
]

const CountdownStub = {
  props: ['text'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

async function mountCard(
  component: Parameters<typeof mountSuspended>[0],
  props: Record<string, unknown> = {},
): Promise<VueWrapper> {
  return await mountSuspended(component, {
    props: { organization, ...props } as never,
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="${id}"]`)
}

describe('organization cards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.post.mockResolvedValue({})
    mocks.lazyFetch.mockReturnValue({
      data: ref({ members, page: 1, pageSize: 50, total: 3 }),
      status: ref('success'),
      error: ref(null),
      refresh: vi.fn(),
    })
  })

  describe('members', () => {
    it('lets an owner change everybody except themselves', async () => {
      const wrapper = await mountCard(MembersCard)

      expect(byTestId(wrapper, 'organization-seats').text())
        .toBe('3 of 10 seats used, 7 left')
      expect(byTestId(wrapper, 'organization-member-role-1').exists())
        .toBe(false)
      expect(byTestId(wrapper, 'organization-member-role-2').exists())
        .toBe(true)
      expect(byTestId(wrapper, 'organization-member-remove-3').exists())
        .toBe(true)
    })

    it('keeps an admin away from owners and the owner role', async () => {
      const wrapper = await mountCard(MembersCard, {
        organization: { ...organization, role: 'admin' },
      })

      expect(byTestId(wrapper, 'organization-member-role-3').exists())
        .toBe(false)
      expect(byTestId(wrapper, 'organization-member-role-2')
        .findAll('option').map(option => option.text()))
        .toEqual(['Admin', 'Member'])
    })

    it('hides Remove once the feature is off, but not the role', async () => {
      const wrapper = await mountCard(MembersCard, {
        organization: { ...organization, canUse: false },
      })

      expect(byTestId(wrapper, 'organization-member-role-2').exists())
        .toBe(true)
      expect(byTestId(wrapper, 'organization-member-remove-2').exists())
        .toBe(false)
    })

    it('asks before it makes somebody an owner', async () => {
      const wrapper = await mountCard(MembersCard)

      mocks.confirm.mockResolvedValueOnce(null)
      await byTestId(wrapper, 'organization-member-role-2').setValue('owner')
      await flushPromises()

      expect(mocks.post).not.toHaveBeenCalled()
      expect((byTestId(wrapper, 'organization-member-role-2')
        .element as HTMLSelectElement).value).toBe('admin')

      await byTestId(wrapper, 'organization-member-role-2').setValue('member')
      await flushPromises()

      expect(mocks.post).toHaveBeenCalledWith('update-member-role', {
        organizationId: '1',
        memberId: '2',
        role: 'member',
      })
      expect(wrapper.emitted('changed')).toHaveLength(1)
    })

    it('removes a member after the countdown', async () => {
      const wrapper = await mountCard(MembersCard)

      await byTestId(wrapper, 'organization-member-remove-2').trigger('click')
      await flushPromises()

      expect(mocks.post).toHaveBeenCalledWith('remove-member', {
        organizationId: '1',
        memberIdOrEmail: '2',
      })
    })
  })

  describe('invitations', () => {
    const invitations: OrganizationInvitationItem[] = [
      ['1', 'open'], ['2', 'expired'], ['3', 'blocked'],
    ].map(([id, state]) => ({
      id: id!,
      email: `guest-${id}@example.com`,
      role: 'member',
      state: state as OrganizationInvitationItem['state'],
      inviterName: 'Person 1',
      expiresAt: '2026-12-26T00:00:00.000Z',
    }))

    it('offers the link only of an invitation that works', async () => {
      const wrapper = await mountCard(InvitationsCard, {
        data: { invitations },
        isLoading: false,
      })

      expect(byTestId(wrapper, 'organization-invitation-copy-1').exists())
        .toBe(true)
      expect(byTestId(wrapper, 'organization-invitation-copy-2').exists())
        .toBe(false)
      expect(byTestId(wrapper, 'organization-invitation-2').text())
        .toContain('Expired')
      expect(byTestId(wrapper, 'organization-invitation-3').text())
        .toContain('Not valid')
    })

    it('sends again with the same role, and cancels', async () => {
      const wrapper = await mountCard(InvitationsCard, {
        data: { invitations },
        isLoading: false,
      })

      await byTestId(wrapper, 'organization-invitation-resend-2')
        .trigger('click')
      await flushPromises()

      expect(mocks.post).toHaveBeenCalledWith('invite-member', {
        organizationId: '1',
        email: 'guest-2@example.com',
        role: 'member',
        resend: true,
      })
      expect(mocks.announce).toHaveBeenCalledOnce()

      await byTestId(wrapper, 'organization-invitation-cancel-1')
        .trigger('click')
      await flushPromises()

      expect(mocks.post).toHaveBeenLastCalledWith('cancel-invitation', {
        invitationId: '1',
      })
      expect(wrapper.emitted('changed')).toHaveLength(2)
    })

    it('sends a new invitation to a checked address', async () => {
      const wrapper = await mountCard(InviteCard)
      const input = wrapper.find('input')

      await input.setValue('not an address')
      await wrapper.find('form').trigger('submit')
      await flushPromises()
      expect(mocks.post).not.toHaveBeenCalled()

      await input.setValue(' guest@example.com ')
      await byTestId(wrapper, 'organization-invite-role').setValue('admin')
      await wrapper.find('form').trigger('submit')

      await vi.waitFor(() => {
        expect(mocks.post).toHaveBeenCalledWith('invite-member', {
          organizationId: '1',
          email: 'guest@example.com',
          role: 'admin',
        })
      })
      await flushPromises()
      expect(wrapper.emitted('invited')).toHaveLength(1)
    })

    it('stops at the last seat', async () => {
      const wrapper = await mountCard(InviteCard, {
        organization: {
          ...organization,
          seats: { total: 3, members: 3, openInvitations: 0, left: 0 },
        },
      })

      expect(byTestId(wrapper, 'organization-no-seats').exists()).toBe(true)
      expect(byTestId(wrapper, 'organization-invite-submit')
        .classes()).toContain('btn-disabled')
    })
  })

  describe('ways out', () => {
    it('hands over: a new owner first, then your own role', async () => {
      const wrapper = await mountCard(HandOverCard)

      mocks.confirm.mockResolvedValueOnce('Hand over')
      await byTestId(wrapper, 'organization-hand-over-member').setValue('2')
      await byTestId(wrapper, 'organization-hand-over-submit').trigger('click')
      await flushPromises()

      expect(mocks.post.mock.calls.map(([, body]) => body)).toEqual([
        { organizationId: '1', memberId: '2', role: 'owner' },
        { organizationId: '1', memberId: '1', role: 'admin' },
      ])
      expect(wrapper.emitted('changed')).toHaveLength(1)
    })

    it('stays an owner when the first step of a hand over fails', async () => {
      const wrapper = await mountCard(HandOverCard)

      mocks.confirm.mockResolvedValueOnce('Hand over')
      mocks.post.mockRejectedValueOnce(new Error('No'))
      await byTestId(wrapper, 'organization-hand-over-member').setValue('2')
      await byTestId(wrapper, 'organization-hand-over-submit').trigger('click')
      await flushPromises()

      expect(mocks.post).toHaveBeenCalledOnce()
    })

    it.each([
      ['leave', LeaveCard, 'organization-leave'],
      ['delete', DeleteCard, 'organization-delete'],
    ])('goes away only after %s worked', async (action, card, testId) => {
      const wrapper = await mountCard(card)

      mocks.post.mockRejectedValueOnce(new Error('No'))
      await byTestId(wrapper, testId).trigger('click')
      await flushPromises()
      expect(mocks.exit).not.toHaveBeenCalled()

      await byTestId(wrapper, testId).trigger('click')
      await flushPromises()
      expect(mocks.post).toHaveBeenLastCalledWith(action, {
        organizationId: '1',
      })
      expect(mocks.exit).toHaveBeenCalledOnce()
    })
  })
})
