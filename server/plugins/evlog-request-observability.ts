import { ARTIFACT_SHARE_HEADER } from '#shared/utils/artifacts'
import {
  redactArtifactStorageKeyPath,
  redactArtifactStorageKeys,
} from '~~/server/utils/artifacts/log-redaction'
import {
  redactArtifactSharePath,
  redactArtifactShareTokens,
} from '~~/server/utils/artifacts/share-redaction'
import {
  redactAuthCredentials,
  redactEventAuthCredentials,
} from '~~/server/utils/auth-log-redaction'

interface MutableLogger {
  set: (data: Record<string, unknown>) => void
}

const MCP_CONTEXT_OMITTED_KEYS = new Set(['session_id'])
const MCP_STRING_MAX_LENGTH = 120
const MCP_ARRAY_MAX_ITEMS = 10

type McpScalar = string | number | boolean

function isMcpScalar(value: unknown): value is McpScalar {
  return typeof value === 'string'
    || typeof value === 'number'
    || typeof value === 'boolean'
}

function boundMcpScalar(value: McpScalar): McpScalar {
  return typeof value === 'string'
    ? value.slice(0, MCP_STRING_MAX_LENGTH)
    : value
}

function boundMcpValue(value: unknown): McpScalar | McpScalar[] | undefined {
  if (isMcpScalar(value)) {
    return boundMcpScalar(value)
  }

  if (!Array.isArray(value)) {
    return undefined
  }

  return value
    .slice(0, MCP_ARRAY_MAX_ITEMS)
    .filter(isMcpScalar)
    .map(boundMcpScalar)
}

export function moveMcpContextToAttributes(event: Record<string, unknown>) {
  const mcpContext = event.mcp

  if (!mcpContext || typeof mcpContext !== 'object') {
    return
  }

  const boundedContext: Record<string, McpScalar | McpScalar[]> = {}

  for (const [key, value] of Object.entries(mcpContext)) {
    const boundedValue = MCP_CONTEXT_OMITTED_KEYS.has(key)
      ? undefined
      : boundMcpValue(value)

    if (boundedValue !== undefined) {
      boundedContext[key] = boundedValue
    }
  }

  event.attributes = {
    ...(event.attributes as Record<string, unknown> | undefined),
    mcp: boundedContext,
  }

  delete event.mcp
}

const QUERY_FREE_PATH_PREFIXES = [
  '/api/v1/admin/',
  '/admin/',
  '/api/auth/',
  '/api/v1/connectors/oauth/callback',
  '/api/v1/google/oauth/callback',
  '/api/v1/google/byo/callback',
  '/api/v1/google/organization/callback',
  '/api/v1/google/drive/created-files/download',
]

/**
 * Drops the query string from admin API paths and admin pages, so an
 * admin's user search text (`?q=`) never reaches the wide event
 * (compliance pre-check C15), from every Better Auth route, whose query
 * carries authorization codes, states and email link tokens, and
 * from the connector and Google OAuth callbacks, whose query carries the
 * authorization code, the state and, for the redirect Picker, the picked
 * file ids, and from the created file download, whose query names a chat
 * and a Drive file. On every other path the values of sign-in credentials
 * and of `google-drive-pick` (a single-use pick id on the page the redirect
 * Picker returns to) are replaced with `redacted`, and a password reset link
 * loses the token in its path (`redactAuthCredentials`).
 */
export function toLoggedPath(path: unknown): unknown {
  if (typeof path !== 'string') {
    return path
  }

  const isQueryFree = QUERY_FREE_PATH_PREFIXES.some((prefix) => {
    return path.startsWith(prefix)
  })

  return redactAuthCredentials(isQueryFree ? path.split('?', 1)[0]! : path)
}

export default defineNitroPlugin((nitroApp) => {
  // Hook BOTH `request` (early, in case logger is already there) AND
  // `beforeResponse` (late, where logger is guaranteed to exist and the
  // wide event has not yet been emitted). The first call sets fields if
  // logger is ready; the second is the safety net. `logger.set()` is
  // idempotent — calling it twice with the same data has no side effects.
  nitroApp.hooks.hook('request', (event) => {
    const logger = (event.context as { log?: MutableLogger }).log

    attachCloudflareMeta(logger, event as H3Event)
  })

  nitroApp.hooks.hook('beforeResponse', (event) => {
    const logger = (event.context as { log?: MutableLogger }).log

    attachCloudflareMeta(logger, event as H3Event)
  })

  nitroApp.hooks.hook('evlog:enrich', (context) => {
    if (typeof context.request?.path === 'string') {
      context.request.path = toLoggedPath(redactArtifactStorageKeyPath(
        redactArtifactSharePath(context.request.path),
      )) as string
    }

    redactArtifactShareTokens(context.event)
    redactArtifactStorageKeys(context.event)
    redactEventAuthCredentials(context.event)

    if (context.headers) {
      Reflect.deleteProperty(context.headers, ARTIFACT_SHARE_HEADER)
    }

    const requestId = context.request?.requestId
    const cfRay = context.headers?.['cf-ray']
    const method = context.request?.method
    const path = toLoggedPath(context.request?.path)

    if (typeof context.event.path === 'string') {
      context.event.path = toLoggedPath(context.event.path)
    }

    if (requestId && !context.event.requestId) {
      context.event.requestId = requestId
    }

    if (!context.event.message && method && path) {
      context.event.message = `${method} ${path}`
    }

    if (cfRay) {
      context.event.requestMeta = {
        ...context.event.requestMeta,
        cfRay,
      }
    }

    moveMcpContextToAttributes(context.event)
  })
})
