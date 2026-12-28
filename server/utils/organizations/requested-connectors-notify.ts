import type { RequestEvent } from 'nuxt/server'
import type { PushNotificationPayload } from '~~/server/utils/push'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { sanitizeEmailName } from '~~/server/utils/account/security-emails'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { listJoinRequestRecipients } from '~~/server/utils/organizations/join'
import {
  deliverOrganizationEmail,
} from '~~/server/utils/organizations/join-emails'
import { isPushConfigured, sendPushNotificationToUser } from '~~/server/utils/push'
import { resolveRequestOrigin } from '~~/server/utils/request-public-origin'
import { readResearchRuntime } from '~~/server/utils/research/runtime'

/**
 * Who hears about a request for a connector (BES-821). A push shows on a lock
 * screen and goes through the servers of Google, Mozilla or Apple, so its text
 * is fixed: no name, connector, reason or note.
 */

type DbClient = ReturnType<typeof useDb>

const EMAIL_INTERVAL_SECONDS = 24 * 60 * 60
const MAX_EMAIL_RECIPIENTS = 5
const MAX_EMAILED_ORGANIZATIONS = 25
const MAX_NOTIFIED_MANAGERS = 20
const MAX_NOTIFIED_MEMBERS = 100
/** An answer or a request is still useful some hours later. */
const PUSH_TTL_SECONDS = 24 * 60 * 60

const { organizationMembers, organizations } = schema

function pushInBackground(
  event: RequestEvent,
  listUserIds: () => Promise<readonly number[]>,
  payload: PushNotificationPayload,
): void {
  const { vapid, waitUntil } = readResearchRuntime(event)

  if (!waitUntil || !isPushConfigured(vapid)) {
    return
  }

  const db = useDb()
  const logger = useRequestLogger(event)
  const origin = resolveRequestOrigin(event)

  async function push() {
    try {
      for (const userId of await listUserIds()) {
        await sendPushNotificationToUser(
          db,
          userId,
          payload,
          vapid,
          waitUntil,
          origin,
          { ttl: PUSH_TTL_SECONDS },
        )
      }
    } catch (exception) {
      logger.set({
        attributes: {
          connectorRequestPush: { error: exceptionMessage(exception) },
        },
      })
    }
  }

  waitUntil(push())
}

/** The owners and admins, for a new request. */
export function pushConnectorRequest(
  event: RequestEvent,
  organization: { id: number, slug: string },
): void {
  const db = useDb()

  pushInBackground(event, async () => {
    const rows = await db
      .select({ userId: organizationMembers.userId })
      .from(organizationMembers)
      .where(and(
        eq(organizationMembers.organizationId, organization.id),
        ne(organizationMembers.role, 'member'),
      ))
      .orderBy(
        sql`case ${organizationMembers.role} when 'owner' then 0 else 1 end`,
        asc(organizationMembers.id),
      )
      .limit(MAX_NOTIFIED_MANAGERS)

    return rows.map(({ userId }) => userId)
  }, {
    title: 'A member asks for a connector',
    body: 'Open the Connectors page of your organization to answer.',
    url: `/organizations/${organization.slug}/connectors`,
    tag: `besidka-connector-requests-${organization.id}`,
  })
}

/** The members whose requests have an answer now. */
export function pushConnectorAnswer(
  event: RequestEvent,
  organizationId: number,
  userIds: readonly number[],
): void {
  if (userIds.length === 0) {
    return
  }

  pushInBackground(
    event,
    async () => [...new Set(userIds)].slice(0, MAX_NOTIFIED_MEMBERS),
    {
      title: 'Your connector request has an answer',
      body: 'Open the Connectors page to see it.',
      url: `/chats/connectors?space=${organizationId}`,
      tag: `besidka-connector-answer-${organizationId}`,
    },
  )
}

interface DueOrganization {
  id: number
  name: string
  slug: string
}

/**
 * Takes the turn to send the email of the day, in one statement. An
 * organization has a turn when a request came after the last email and that
 * email is a day old.
 */
async function claimConnectorRequestEmails(
  db: DbClient,
  now: Date,
  organizationId?: number,
): Promise<DueOrganization[]> {
  const seconds = Math.floor(now.getTime() / 1000)

  return await db.all<DueOrganization>(sql`
    update ${organizations} set connector_requests_emailed_at = ${seconds}
    where id in (
      select o.id from organizations o
      where o.suspended_at is null
        and (${organizationId ?? null} is null
          or o.id = ${organizationId ?? null})
        and coalesce(o.connector_requests_emailed_at, 0)
          <= ${seconds - EMAIL_INTERVAL_SECONDS}
        and exists (
          select 1 from organization_connector_requests r
          where r.organization_id = o.id
            and r.status = 'pending'
            and r.created_at > coalesce(o.connector_requests_emailed_at, 0)
        )
      limit ${MAX_EMAILED_ORGANIZATIONS}
    )
    returning id, name, slug
  `)
}

/**
 * One email a day for all new requests of an organization. The first request
 * sends it at once, and the hourly sweep sends the one for the requests that
 * came during the day after it.
 */
export async function sendConnectorRequestEmails(
  db: DbClient,
  input: { origin: string, now: Date, organizationId?: number },
): Promise<void> {
  const due = await claimConnectorRequestEmails(
    db,
    input.now,
    input.organizationId,
  )

  for (const organization of due) {
    const recipients = await listJoinRequestRecipients(
      db,
      organization.id,
      MAX_EMAIL_RECIPIENTS,
    )
    const name = sanitizeEmailName(organization.name, 'your organization')
    const heading = `Members of ${name} ask for connectors on Besidka`

    await deliverOrganizationEmail(recipients.map(({ email }) => email), {
      preview: heading,
      heading,
      intro: `Members of the organization ${name} asked for connectors that `
        + 'are not on its list. You can approve or decline each request.',
      ctaLabel: 'See the requests',
      url: `${input.origin}/organizations/${organization.slug}/connectors`,
      footnote: 'You get this email because you are an owner or admin of the '
        + 'organization. We send at most one a day. You can turn requests '
        + 'off on the same page.',
    })
  }
}
