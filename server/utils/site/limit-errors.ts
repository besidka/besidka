import type { KeyScope } from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import {
  FREE_ACCESS_BUSY_CODE,
  FREE_ACCESS_LIMIT_CODE,
  FREE_ACCESS_TOO_LONG_CODE,
} from '#shared/utils/free-access-limits'
import { SITE_KEY_ERROR_COPY } from '~~/server/utils/keys/owner-copy'

/**
 * What a person reads when a limit of free access stops a request (BES-802).
 * No text names an amount or how much of the limit of the site is left. A
 * member of an organization may not be allowed to use an own key, so there
 * nobody is told to add one.
 */

const FREE_ACCESS_ERROR_CODES = [
  FREE_ACCESS_LIMIT_CODE,
  FREE_ACCESS_TOO_LONG_CODE,
  FREE_ACCESS_BUSY_CODE,
] as const

export type FreeAccessErrorCode = typeof FREE_ACCESS_ERROR_CODES[number]

export interface FreeAccessError extends Error {
  code: FreeAccessErrorCode
  status: number
  why?: string
  fix?: string
  /** False in an organization. */
  isOwnKeyOffered: boolean
}

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000

function createFreeAccessError(
  { space }: Pick<KeyScope, 'space'>,
  { fix, ...error }: {
    code: FreeAccessErrorCode
    message: string
    status: number
    why: string
    fix: { ownKey: string, organization: string }
  },
): FreeAccessError {
  const isOwnKeyOffered = space.type === 'personal'

  return Object.assign(createError({
    ...error,
    fix: isOwnKeyOffered ? fix.ownKey : fix.organization,
  }), { code: error.code, isOwnKeyOffered })
}

const GO_ON_FIX = {
  ownKey: 'Add your own key to go on now, or choose another model.',
  organization: 'Choose another model.',
}

/** `in 5 hours`, until the day in UTC ends. */
function describeReset(now: Date): string {
  const tomorrow = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  )
  const hours = Math.floor((tomorrow - now.getTime()) / MILLISECONDS_PER_HOUR)

  return hours < 1
    ? 'in less than an hour'
    : `in about ${hours} ${hours === 1 ? 'hour' : 'hours'}`
}

export function createPersonLimitError(scope: KeyScope, now = new Date()) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_LIMIT_CODE,
    message: 'You have used your free messages for today',
    status: 429,
    why: `You get new ones at 00:00 UTC, ${describeReset(now)}.`,
    fix: GO_ON_FIX,
  })
}

/** For all accounts behind one IP address together (BES-803). */
export function createNetworkLimitError(scope: KeyScope, now = new Date()) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_LIMIT_CODE,
    message: 'The free messages of your network are used up for today',
    status: 429,
    why: 'Everybody on the same internet connection shares them. New ones '
      + `come at 00:00 UTC, ${describeReset(now)}.`,
    fix: GO_ON_FIX,
  })
}

export function createSiteDayLimitError(scope: KeyScope, now = new Date()) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_LIMIT_CODE,
    message: 'The free messages of this model are used up for today',
    status: 429,
    why: 'Everybody shares them. New ones come at 00:00 UTC, '
      + `${describeReset(now)}.`,
    fix: GO_ON_FIX,
  })
}

export function createFreeAccessEndedError(scope: KeyScope) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_LIMIT_CODE,
    message: 'This model is no longer free',
    status: 429,
    why: 'The free offer for it has ended.',
    fix: GO_ON_FIX,
  })
}

/** For a request that would fit on its own, but others are still running. */
export function createFreeAccessBusyError(scope: KeyScope) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_BUSY_CODE,
    message: 'Too many free answers are being written right now',
    status: 429,
    why: 'Each one holds a part of today\'s free use until it is ready.',
    fix: {
      ownKey: 'Try again in a minute, or add your own key.',
      organization: 'Try again in a minute, or choose another model.',
    },
  })
}

export function createFreeAccessTooLongError(scope: KeyScope) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_TOO_LONG_CODE,
    message: 'This message is too long for a free model',
    status: 413,
    why: 'It counts together with the chat before it, the attached files and '
      + 'the results of tools.',
    fix: {
      ownKey: 'Start a new chat, send less, or add your own key.',
      organization: 'Start a new chat, send less, or choose another model.',
    },
  })
}

export function createFreeAccessFileError(scope: KeyScope) {
  return createFreeAccessError(scope, {
    code: FREE_ACCESS_TOO_LONG_CODE,
    message: 'A free model reads only text and images',
    status: 415,
    why: 'This chat has a PDF, a sound, a video or a moving image, and nobody '
      + 'can tell what it costs before it is read.',
    fix: {
      ownKey: 'Send the text of the file, or add your own key.',
      organization: 'Send the text of the file, or choose another model.',
    },
  })
}

/** The price or the network is not known right now, so no limit would hold. */
export function createFreeAccessUnknownError() {
  return createError({ ...SITE_KEY_ERROR_COPY, status: 503 })
}

/** Such an error never came from a provider, so its words must stay. */
export function isFreeAccessError(error: unknown): error is FreeAccessError {
  return error instanceof Error
    && 'code' in error
    && 'isOwnKeyOffered' in error
    && FREE_ACCESS_ERROR_CODES.some(code => code === error.code)
}
