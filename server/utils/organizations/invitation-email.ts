import type { OrganizationRole } from '#shared/utils/organizations'
import { and, eq, sql } from 'drizzle-orm'
import {
  ORGANIZATION_INVITATION_EMAILS_PER_ADDRESS_A_DAY,
  ORGANIZATION_INVITATION_EMAILS_PER_SENDER_A_DAY,
  buildOrganizationInvitationPath,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import { sanitizeEmailName } from '~~/server/utils/account/security-emails'
import { hashAuthStorageKey } from '~~/server/utils/auth-secondary-storage'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { resolveServerLogger } from '~~/server/utils/files/logger'

const DAY_IN_SECONDS = 24 * 60 * 60
const RECIPIENT_HASH_PREFIX = 'organization-invitation-email'

const ROLE_DESCRIPTIONS: Record<OrganizationRole, string> = {
  owner: 'an owner',
  admin: 'an admin',
  member: 'a member',
}

interface InvitationEmailContent {
  organizationName: string
  inviterName: string
  inviterEmail: string
  role: OrganizationRole
  expiresAt: Date
  url: string
}

interface InvitationDelivery {
  invitation: {
    id: string | number
    email: string
    role: string
    expiresAt: Date
  }
  organizationName: string
  inviter: { id: string | number, name: string, email: string }
  origin: string
}

export interface InvitationDeliveryResult {
  inviterId: string
  isEmailSent: boolean
}

export function buildInvitationEmailProps(
  content: InvitationEmailContent,
): Record<string, string> {
  const organizationName = sanitizeEmailName(
    content.organizationName,
    'an organization',
  )
  const inviterName = sanitizeEmailName(content.inviterName, 'Someone')

  return {
    preview: `Join ${organizationName} on Besidka`,
    heading: `Join ${organizationName} on Besidka`,
    intro: `${inviterName} (${content.inviterEmail}) invited you to join the `
      + `organization ${organizationName} as `
      + `${ROLE_DESCRIPTIONS[content.role]}. You can read what the `
      + 'organization can see before you accept.',
    ctaLabel: 'See the invitation',
    url: content.url,
    footnote: 'The invitation works only for this email address, until '
      + `${content.expiresAt.toUTCString()}. If you do not know the sender, `
      + 'you can safely ignore this email.',
  }
}

/**
 * Counts one email for the address and the sender, or refuses it. Besidka
 * sends these to people who never asked for them, so a sender must not be
 * able to flood a mailbox. The check and the count are one statement: D1 runs
 * writes one after another, so requests that arrive together cannot all read
 * the same number.
 */
async function claimInvitationEmail(
  db: ReturnType<typeof useDb>,
  email: string,
  senderId: number,
): Promise<boolean> {
  const { organizationInvitationEmails: emails } = schema
  const recipientHash = await hashAuthStorageKey(RECIPIENT_HASH_PREFIX, email)
  const now = Math.floor(Date.now() / 1000)
  const dayAgo = now - DAY_IN_SECONDS
  const rows = await db.all(sql`
    insert into ${emails}
      (created_at, updated_at, recipient_hash, sender_id)
    select ${now}, ${now}, ${recipientHash}, ${senderId}
    where (
      select count(*) from ${emails}
      where recipient_hash = ${recipientHash} and created_at > ${dayAgo}
    ) < ${ORGANIZATION_INVITATION_EMAILS_PER_ADDRESS_A_DAY}
    and (
      select count(*) from ${emails}
      where sender_id = ${senderId} and created_at > ${dayAgo}
    ) < ${ORGANIZATION_INVITATION_EMAILS_PER_SENDER_A_DAY}
    returning id
  `)

  return rows.length > 0
}

/**
 * Sends the email of a new invitation, or of one that somebody sends again.
 * Whoever sends it again answers for it from then on: an invitation counts
 * only while its sender manages the organization, so one whose first sender
 * has left works again. The invitation is saved whatever happens here, and
 * the page offers the link when the email did not go out.
 */
export async function deliverInvitationEmail(
  db: ReturnType<typeof useDb>,
  delivery: InvitationDelivery,
): Promise<InvitationDeliveryResult> {
  const { invitation, inviter } = delivery
  const inviterId = String(inviter.id)
  const email = invitation.email.toLowerCase()
  const url = `${delivery.origin}${
    buildOrganizationInvitationPath(invitation.id)
  }`

  await db
    .update(schema.organizationInvitations)
    .set({ inviterId: Number(inviterId) })
    .where(and(
      eq(schema.organizationInvitations.id, Number(invitation.id)),
      eq(schema.organizationInvitations.status, 'pending'),
    ))

  if (import.meta.dev) {
    // eslint-disable-next-line no-console
    console.log(`Organization invitation link for ${email}: ${url}`)

    return { inviterId, isEmailSent: true }
  }

  try {
    if (!await claimInvitationEmail(db, email, Number(inviterId))) {
      resolveServerLogger().set({
        attributes: { organizationInvitationEmail: { isLimited: true } },
      })

      return { inviterId, isEmailSent: false }
    }

    const props = buildInvitationEmailProps({
      organizationName: delivery.organizationName,
      inviterName: inviter.name,
      inviterEmail: inviter.email,
      role: invitation.role as OrganizationRole,
      expiresAt: new Date(invitation.expiresAt),
      url,
    })

    await sendTemplateEmail({
      to: email,
      subject: props.heading!,
      template: 'ActionEmail',
      props,
    })

    return { inviterId, isEmailSent: true }
  } catch (exception) {
    resolveServerLogger().set({
      attributes: {
        organizationInvitationEmail: { error: exceptionMessage(exception) },
      },
    })

    return { inviterId, isEmailSent: false }
  }
}
