import type {
  ReceivedOrganizationInvitation,
} from '#shared/types/organizations.d'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { listReceivedInvitations } from '~~/server/utils/organizations/queries'
import {
  requireOrganizationRequester,
} from '~~/server/utils/organizations/request'

const INVITATION_ID_PATTERN = /^[1-9]\d{0,14}$/

/**
 * One invitation, for the person it was sent to. Ids are easy to guess, so
 * every other case gets the same 404: another address, an address that is not
 * verified, an invitation that has ended, or one that was used.
 */
export default defineEventHandler(
  async (event): Promise<ReceivedOrganizationInvitation> => {
    const { access } = await requireOrganizationRequester(event)
    const { id } = getDecodedRouterParams(event)
    const [invitation] = access.canUse
      && access.verifiedEmail
      && INVITATION_ID_PATTERN.test(id ?? '')
      ? await listReceivedInvitations(
        useDb(),
        access.verifiedEmail,
        Number(id),
      )
      : []

    if (!invitation) {
      throw createError({ message: 'Invitation not found', status: 404 })
    }

    return invitation
  },
)
