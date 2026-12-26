import { APIError } from 'better-auth/api'
import { ORGANIZATION_SOLE_OWNER } from '#shared/utils/organizations'

/**
 * The text that the triggers `trg_organization_members_last_owner_*` raise.
 * They refuse the write that would leave an organization without an owner.
 * A count in code cannot: two owners who leave at the same moment both count
 * two, and D1 has no transaction around a read and a write.
 */
const LAST_OWNER_MARKER = 'organization_last_owner'
const MAX_ERROR_CAUSE_DEPTH = 5

export function isLastOwnerViolation(exception: unknown): boolean {
  let current: unknown = exception

  for (let depth = 0; depth < MAX_ERROR_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) {
      return false
    }

    if (current.message.includes(LAST_OWNER_MARKER)) {
      return true
    }

    current = current.cause
  }

  return false
}

/** The answer to an account deletion that would take the last owner away. */
export function createSoleOwnerError(): APIError {
  return new APIError('CONFLICT', {
    message: 'You are the only owner of an organization that has other '
      + 'members. Make someone else an owner or delete the organization '
      + 'first.',
    code: ORGANIZATION_SOLE_OWNER,
  })
}

type EndpointHandler = (...args: never[]) => Promise<unknown>

/**
 * Gives an endpoint of the plugin the same 400 for a refused write that the
 * plugin gives when its own count finds one owner. Without it the person who
 * loses the race would see a 500.
 */
export function withLastOwnerAnswer<Endpoint extends EndpointHandler>(
  endpoint: Endpoint,
): Endpoint {
  async function answer(...args: Parameters<Endpoint>): Promise<unknown> {
    try {
      return await endpoint(...args)
    } catch (exception) {
      if (!isLastOwnerViolation(exception)) {
        throw exception
      }

      throw new APIError('BAD_REQUEST', {
        message: 'An organization needs an owner',
        code: 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER',
      })
    }
  }

  return Object.assign(answer, endpoint) as unknown as Endpoint
}
