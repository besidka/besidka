import { recordAdminTelemetry } from '~~/server/utils/organizations/telemetry/record'

/**
 * The changes that go through the endpoints of the Better Auth plugin. Their
 * answer names the organization and the person, the body only row ids. The
 * address of an invited person who is no member yet is left out.
 */

type DbClient = ReturnType<typeof useDb>

interface PluginRequest {
  path: string
  userId: number
  body: Record<string, unknown> | undefined
  returned: unknown
}

function readId(value: unknown, field: string): number | null {
  const id = value !== null && typeof value === 'object'
    ? Number((value as Record<string, unknown>)[field])
    : Number.NaN

  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function readRole(value: unknown): string | undefined {
  const { role } = (value ?? {}) as { role?: unknown }

  return typeof role === 'string' ? role : undefined
}

/** Call it after a request that worked. Other endpoints add nothing. */
export async function recordPluginChange(
  db: DbClient,
  { body, path, returned, userId }: PluginRequest,
): Promise<void> {
  const answer = (returned ?? {}) as Record<string, unknown>
  const organizationId = readId(body, 'organizationId')
    ?? readId(answer, 'organizationId')
    ?? readId(answer.member, 'organizationId')

  if (organizationId === null) {
    return
  }

  const change = { organizationId, actorUserId: userId }

  switch (path) {
    case '/organization/update':
      return await recordAdminTelemetry(db, change, 'organization-update')
    case '/organization/invite-member':
      return await recordAdminTelemetry(db, change, 'invitation-send', {
        role: readRole(body),
      })
    case '/organization/cancel-invitation':
      return await recordAdminTelemetry(db, change, 'invitation-cancel', {
        role: readRole(answer),
      })
    case '/organization/accept-invitation':
      return await recordAdminTelemetry(db, change, 'member-join', {
        role: readRole(answer.member),
      })
    case '/organization/leave':
      return await recordAdminTelemetry(db, change, 'member-leave')
    case '/organization/remove-member':
      return await recordAdminTelemetry(db, change, 'member-remove', {
        memberUserId: readId(answer.member, 'userId') ?? undefined,
      })
    case '/organization/update-member-role':
      return await recordAdminTelemetry(db, change, 'member-role', {
        memberUserId: readId(answer, 'userId') ?? undefined,
        role: readRole(body),
      })
  }
}
