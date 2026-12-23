import type { ToolSet } from 'ai'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { findGoogleCatalogTool } from '#shared/utils/google-tool-catalog'
import { GOOGLE_DOCS_EDIT_MAX_CHANGES } from '#shared/utils/google-docs-edit'
import {
  GOOGLE_SHEETS_EDIT_MAX_CHANGES,
  GOOGLE_SHEETS_EDIT_TOOL_NAME,
} from '#shared/utils/google-sheets-edit'
import { GOOGLE_DOCS_EDIT_FAILURE_MESSAGES } from '~~/server/utils/google/docs-edit-messages'
import {
  GOOGLE_SHEETS_EDIT_CHANGE_CODES,
  GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES,
} from '~~/server/utils/google/sheets-edit-messages'

export type GoogleToolCallOutcome
  = | 'ok'
    | 'invalid_input'
    | 'refused'
    | 'call_cap'
    | 'not_connected'
    | 'needs_reauth'
    | 'missing_scope'
    | 'token_unavailable'
    | 'http_error'
    | 'too_large'
    | 'timeout'
    | 'unreachable'
    | 'error'

/**
 * One Google tool call as the wide event and the stored reply know it.
 * `code` is Besidka's own failure code, `httpStatus` is Google's HTTP
 * status and `reason` is Google's error reason after the allowlist. Titles,
 * ids, addresses, arguments, windows and Google's own text never belong
 * here.
 */
export interface GoogleToolCallRecord {
  tool: string
  outcome: GoogleToolCallOutcome
  code?: string
  httpStatus?: number
  reason?: string
  changeIndex?: number
  durationMs?: number
  items?: number
}

export interface GoogleToolFailureDetail {
  outcome: GoogleToolCallOutcome
  code?: string
  httpStatus?: number
  reason?: string
  changeIndex?: number
}

export const GOOGLE_TOOL_GENERIC_ERROR_TEXT = 'The Google tool did not '
  + 'return a result.'

const FAILURE_DETAIL = Symbol('googleToolFailureDetail')
const OTHER_REASON = 'other'
const ERROR_TEXT_PREFIX = 'The Google tool did not return a result: '

const LOGGED_REASONS: ReadonlySet<string> = new Set([
  'forbidden',
  'insufficientPermissions',
  'accessNotConfigured',
  'SERVICE_DISABLED',
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
  'PERMISSION_DENIED',
  'insufficientFilePermissions',
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'quotaExceeded',
  'calendarUsageLimitsExceeded',
  'notFound',
  'badRequest',
  'invalid',
  'authError',
  'backendError',
  'duplicate',
  'timeRangeEmpty',
  'required',
  'unauthorized',
  'dailyLimitExceeded',
])

const NAMED_HTTP_STATUSES: readonly number[] = [
  400,
  401,
  403,
  404,
  409,
  410,
  412,
  413,
  429,
  500,
  502,
  503,
  504,
]

const GENERIC_HTTP_TEXT = `${ERROR_TEXT_PREFIX}Google answered with an error.`

/**
 * What both the model and the stored chat say about a write Google did not
 * answer clearly.
 */
export const GOOGLE_UNCONFIRMED_WRITE_MESSAGE = 'Google did not confirm the '
  + 'change, so it may or may not have been made. Check before trying again.'
const UNCONFIRMED_WRITE_TEXT
  = `${ERROR_TEXT_PREFIX}${GOOGLE_UNCONFIRMED_WRITE_MESSAGE}`

const AMBIGUOUS_WRITE_OUTCOMES: ReadonlySet<GoogleToolCallOutcome> = new Set([
  'timeout',
  'unreachable',
  'error',
])
const SERVER_ERROR_STATUS_FLOOR = 500

const FIXED_ERROR_TEXT: Readonly<
  Partial<Record<GoogleToolCallOutcome, string>>
> = {
  invalid_input: `${ERROR_TEXT_PREFIX}the model's request was not valid, so `
    + 'nothing was sent to Google.',
  call_cap: `${ERROR_TEXT_PREFIX}the limit of Google tool calls for this `
    + 'message was reached, so nothing was sent to Google.',
  not_connected: `${ERROR_TEXT_PREFIX}Google is not connected for this `
    + 'account.',
  needs_reauth: `${ERROR_TEXT_PREFIX}Google no longer accepts the connection `
    + 'and it has to be connected again.',
  missing_scope: `${ERROR_TEXT_PREFIX}the Google connection does not have `
    + 'the access this tool needs.',
  token_unavailable: `${ERROR_TEXT_PREFIX}Besidka could not get a Google `
    + 'access token.',
  too_large: `${ERROR_TEXT_PREFIX}Google's answer was too large to use.`,
  timeout: `${ERROR_TEXT_PREFIX}Google did not answer in time.`,
  unreachable: `${ERROR_TEXT_PREFIX}Google could not be reached.`,
}

/**
 * The sentences of a definite refusal (outcome `refused`): the call was
 * stopped before anything changed, or Google refused it, and the code says
 * why. Each is fixed text keyed by Besidka's own code.
 */
const REFUSAL_TEXTS: readonly string[] = [
  ...Object.values(GOOGLE_DOCS_EDIT_FAILURE_MESSAGES).flatMap((text) => {
    return [
      refusalSentence(text),
      ...numberedRefusals(text, GOOGLE_DOCS_EDIT_MAX_CHANGES),
    ]
  }),
  ...Object.values(GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES).map((text) => {
    return refusalSentence(text)
  }),
  ...GOOGLE_SHEETS_EDIT_CHANGE_CODES.flatMap((code) => {
    return numberedRefusals(
      GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES[code],
      GOOGLE_SHEETS_EDIT_MAX_CHANGES,
    )
  }),
]

function numberedRefusals(text: string, count: number): string[] {
  return Array.from({ length: count }, (_value, index) => {
    return refusalSentence(text, index)
  })
}

function isChangeIndex(value: unknown): value is number {
  return Number.isInteger(value)
    && (value as number) >= 0
    && (value as number) < GOOGLE_SHEETS_EDIT_MAX_CHANGES
}

function refusalSentence(text: string, changeIndex?: number): string {
  const prefix = isChangeIndex(changeIndex)
    ? `Change ${changeIndex + 1}: `
    : ''

  return `${ERROR_TEXT_PREFIX}${prefix}${text}`
}

function refusalText(record: GoogleToolCallRecord): string {
  const { tool, code, changeIndex } = record
  const texts: Readonly<Record<string, string>>
    = tool === GOOGLE_SHEETS_EDIT_TOOL_NAME
      ? GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES
      : GOOGLE_DOCS_EDIT_FAILURE_MESSAGES

  if (code === undefined || !Object.hasOwn(texts, code)) {
    return GOOGLE_TOOL_GENERIC_ERROR_TEXT
  }

  const sentence = refusalSentence(texts[code] as string, changeIndex)

  return PERSISTED_ERROR_TEXTS.has(sentence)
    ? sentence
    : refusalSentence(texts[code] as string)
}

function httpErrorText(httpStatus: number | undefined): string {
  return httpStatus !== undefined && NAMED_HTTP_STATUSES.includes(httpStatus)
    ? `${ERROR_TEXT_PREFIX}Google answered ${httpStatus}.`
    : GENERIC_HTTP_TEXT
}

const PERSISTED_ERROR_TEXTS: ReadonlySet<string> = new Set([
  GOOGLE_TOOL_GENERIC_ERROR_TEXT,
  GENERIC_HTTP_TEXT,
  UNCONFIRMED_WRITE_TEXT,
  ...Object.values(FIXED_ERROR_TEXT),
  ...REFUSAL_TEXTS,
  ...NAMED_HTTP_STATUSES.map(status => httpErrorText(status)),
])

export function markGoogleToolFailure<E extends object>(
  error: E,
  detail: GoogleToolFailureDetail,
): E {
  Object.defineProperty(error, FAILURE_DETAIL, {
    value: detail,
    enumerable: false,
    configurable: true,
    writable: true,
  })

  return error
}

export function readGoogleToolFailure(
  error: unknown,
): GoogleToolFailureDetail | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined
  }

  return (error as { [FAILURE_DETAIL]?: GoogleToolFailureDetail })[
    FAILURE_DETAIL
  ]
}

export function googleReasonForLog(
  reason: string | null | undefined,
): string | undefined {
  if (!reason) {
    return undefined
  }

  return LOGGED_REASONS.has(reason) ? reason : OTHER_REASON
}

function isUnconfirmedWrite(record: GoogleToolCallRecord): boolean {
  if (findGoogleCatalogTool(record.tool)?.kind !== 'write') {
    return false
  }

  if (record.outcome === 'http_error') {
    return record.httpStatus === undefined
      || record.httpStatus >= SERVER_ERROR_STATUS_FLOOR
  }

  return AMBIGUOUS_WRITE_OUTCOMES.has(record.outcome)
}

/**
 * The sentence a failed Google tool call keeps in `messages.parts`. It is
 * chosen from Besidka's own outcome record and never from the error text,
 * which can echo Google's words or the request. Every possible sentence is
 * in `PERSISTED_ERROR_TEXTS`.
 */
export function googleToolPersistedErrorText(
  record: GoogleToolCallRecord | undefined,
): string {
  if (!record) {
    return GOOGLE_TOOL_GENERIC_ERROR_TEXT
  }

  if (isUnconfirmedWrite(record)) {
    return UNCONFIRMED_WRITE_TEXT
  }

  if (record.outcome === 'http_error') {
    return httpErrorText(record.httpStatus)
  }

  if (record.outcome === 'refused') {
    return refusalText(record)
  }

  return FIXED_ERROR_TEXT[record.outcome] ?? GOOGLE_TOOL_GENERIC_ERROR_TEXT
}

export function isGooglePersistedErrorText(text: unknown): boolean {
  return typeof text === 'string' && PERSISTED_ERROR_TEXTS.has(text)
}

function itemsOf(result: unknown): number | undefined {
  if (typeof result !== 'object' || result === null) {
    return undefined
  }

  const { references } = result as { references?: unknown }

  return Array.isArray(references) ? references.length : undefined
}

export interface GoogleToolCallLog {
  wrap: (tools: ToolSet) => ToolSet
  recordInvalidInput: (toolCallId: string, toolName: string) => void
  outcomeOf: (toolCallId: string) => GoogleToolCallRecord | undefined
}

export function createGoogleToolCallLog(
  logger: LoggerLike,
): GoogleToolCallLog {
  const records = new Map<string, GoogleToolCallRecord>()
  const wrappedToolNames = new Set<string>()

  function record(
    toolCallId: string | undefined,
    entry: GoogleToolCallRecord,
  ): void {
    if (toolCallId !== undefined) {
      records.set(toolCallId, entry)
    }

    logger.set({ attributes: { googleToolCalls: [entry] } })
  }

  function wrapTool(
    toolName: string,
    declared: ToolSet[string],
  ): ToolSet[string] {
    const original = declared.execute as (
      input: unknown,
      options: unknown,
    ) => unknown

    return {
      ...declared,
      async execute(callInput: unknown, options: unknown) {
        const toolCallId = (options as { toolCallId?: unknown } | undefined)
          ?.toolCallId
        const key = typeof toolCallId === 'string' ? toolCallId : undefined
        const startedAt = Date.now()

        try {
          const result = await original.call(declared, callInput, options)
          const items = itemsOf(result)

          record(key, {
            tool: toolName,
            outcome: 'ok',
            durationMs: Date.now() - startedAt,
            ...(items !== undefined ? { items } : {}),
          })

          return result
        } catch (exception) {
          const detail = readGoogleToolFailure(exception)

          record(key, {
            tool: toolName,
            outcome: detail?.outcome ?? 'error',
            ...(detail?.code !== undefined ? { code: detail.code } : {}),
            ...(detail?.httpStatus !== undefined
              ? { httpStatus: detail.httpStatus }
              : {}),
            ...(detail?.reason !== undefined ? { reason: detail.reason } : {}),
            ...(detail?.changeIndex !== undefined
              ? { changeIndex: detail.changeIndex }
              : {}),
            durationMs: Date.now() - startedAt,
          })

          throw exception
        }
      },
    } as ToolSet[string]
  }

  return {
    wrap(tools) {
      return Object.fromEntries(
        Object.entries(tools).map(([toolName, declared]) => {
          wrappedToolNames.add(toolName)

          return [
            toolName,
            typeof declared.execute === 'function'
              ? wrapTool(toolName, declared)
              : declared,
          ]
        }),
      )
    },
    recordInvalidInput(toolCallId, toolName) {
      if (!wrappedToolNames.has(toolName) || records.has(toolCallId)) {
        return
      }

      record(toolCallId, { tool: toolName, outcome: 'invalid_input' })
    },
    outcomeOf(toolCallId) {
      return records.get(toolCallId)
    },
  }
}
