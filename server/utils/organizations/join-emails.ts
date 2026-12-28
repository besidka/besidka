import type { RequestEvent } from 'nuxt/server'
import type { Joiner } from '~~/server/utils/organizations/join'
import { sanitizeEmailName } from '~~/server/utils/account/security-emails'
import { resolvePublicOrigin } from '~~/server/utils/auth-hosts'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { resolveServerLogger } from '~~/server/utils/files/logger'
import {
  claimJoinRequestEmail,
  listJoinRequestRecipients,
} from '~~/server/utils/organizations/join'

const MAX_RECIPIENTS = 5

interface JoinEmailOrganization {
  id: number
  name: string
}

function resolveOrigin(event: RequestEvent): string {
  const config = useRuntimeConfig()

  return resolvePublicOrigin(
    event.url,
    config.public.baseUrl,
    config.authAdditionalAllowedHosts,
  )
}

/** One failed address never stops the others. */
export async function deliverOrganizationEmail(
  to: string[],
  props: Record<string, string>,
): Promise<void> {
  if (import.meta.dev) {
    // eslint-disable-next-line no-console
    console.log(`"${props.heading}" for ${to.join(', ')}: ${props.url}`)

    return
  }

  for (const address of to) {
    try {
      await sendTemplateEmail({
        to: address,
        subject: props.heading!,
        template: 'ActionEmail',
        props,
      })
    } catch (exception) {
      resolveServerLogger().set({
        attributes: {
          organizationEmail: { error: exceptionMessage(exception) },
        },
      })
    }
  }
}

/**
 * Tells the owners and admins that somebody waits, at most once an hour for
 * an organization. The request is saved whatever happens here.
 */
export async function sendJoinRequestEmail(
  event: RequestEvent,
  input: {
    organization: JoinEmailOrganization & { slug: string }
    requestId: number
    person: { name: string, email: string }
  },
): Promise<void> {
  const db = useDb()
  const { organization, person } = input

  if (!await claimJoinRequestEmail(db, organization.id, input.requestId)) {
    return
  }

  const recipients = await listJoinRequestRecipients(
    db,
    organization.id,
    MAX_RECIPIENTS,
  )
  const organizationName = sanitizeEmailName(
    organization.name,
    'your organization',
  )
  const personName = sanitizeEmailName(person.name, 'Someone')
  const heading = `A request to join ${organizationName} on Besidka`

  await deliverOrganizationEmail(recipients.map(({ email }) => email), {
    preview: heading,
    heading,
    intro: `${personName} (${person.email}) asks to join the organization `
      + `${organizationName}. Approve the request only if you know the `
      + 'person.',
    ctaLabel: 'See the requests',
    url: `${resolveOrigin(event)}/organizations/${
      organization.slug
    }/invitations`,
    footnote: 'You get this email because you are an owner or admin of the '
      + 'organization. We send at most one an hour, so more people may be '
      + 'waiting on the page.',
  })
}

export async function sendJoinApprovedEmail(
  event: RequestEvent,
  organization: JoinEmailOrganization,
  joiner: Joiner,
): Promise<void> {
  const organizationName = sanitizeEmailName(
    organization.name,
    'an organization',
  )
  const heading = `You joined ${organizationName} on Besidka`

  await deliverOrganizationEmail([joiner.email], {
    preview: heading,
    heading,
    intro: `Your request to join the organization ${organizationName} is `
      + 'approved. You are a member now.',
    ctaLabel: 'See your organizations',
    url: `${resolveOrigin(event)}/profile/organizations`,
    footnote: 'You can leave the organization at any time.',
  })
}
