import type { AuthSession } from '~~/server/types/h3-context'
import type { ChatBackgroundRound } from '~~/server/utils/chats/background/context'
import type { BackgroundRunRow } from '~~/server/utils/chats/background/runs'

type LocalFetch = (
  path: string,
  init: Record<string, unknown>,
) => Promise<Response>

export interface ChatRoundResult {
  /** Null when the round ran and stored its reply. */
  error: string | null
}

/**
 * The session that the chat route reads for a background round. It carries
 * only who the user is: no cookie or token exists, and nothing outside this
 * request can use it.
 */
function createBackgroundSession(userId: number): AuthSession {
  return { user: { id: String(userId) } } as unknown as AuthSession
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = JSON.parse(await response.text()) as { message?: unknown }

    if (typeof body.message === 'string' && body.message) {
      return body.message
    }
  } catch {
    return `The round answered ${response.status}`
  }

  return `The round answered ${response.status}`
}

/**
 * Reads the reply stream to its end, because the route works only as long as
 * somebody reads. Nobody needs the bytes: the route stores the reply. When
 * the Worker that asked for the round goes away, the reader is canceled and
 * the route stores what it has.
 */
async function drainResponse(
  response: Response,
  signal: AbortSignal | undefined,
): Promise<void> {
  const reader = response.body?.getReader()

  if (!reader) {
    return
  }

  function cancelReader() {
    reader?.cancel('background-step-canceled').catch(() => undefined)
  }

  signal?.addEventListener('abort', cancelReader, { once: true })

  try {
    while (!(await reader.read()).done) {
      continue
    }
  } finally {
    signal?.removeEventListener('abort', cancelReader)
  }
}

/**
 * Runs one round of a reply through the same route as the page, for the user
 * who owns the chat. All its checks apply: consent, keys, permissions and
 * the claim that lets a round run once.
 */
export async function runChatRound(input: {
  localFetch: LocalFetch
  platform: Record<string, unknown>
  waitUntil?: (promise: Promise<unknown>) => void
  run: BackgroundRunRow
  slug: string
  round: number
  runId: string
  background: ChatBackgroundRound
  signal?: AbortSignal
}): Promise<ChatRoundResult> {
  const { background, platform, run, signal, waitUntil } = input
  const origin = run.appOrigin ? new URL(run.appOrigin) : null
  const response = await input.localFetch(`/api/v1/chats/${input.slug}`, {
    method: 'POST',
    ...(origin
      ? { host: origin.host, protocol: origin.protocol }
      : {}),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      continue: { messageId: run.messageId, round: input.round },
      runId: input.runId,
      ...(run.timeZone ? { timeZone: run.timeZone } : {}),
    }),
    context: {
      waitUntil,
      _platform: {
        ...platform,
        authSession: createBackgroundSession(run.userId),
        chatBackgroundRound: background,
      },
    },
  })

  if (!response.ok) {
    return { error: await readErrorMessage(response) }
  }

  await drainResponse(response, signal)

  return {
    error: background.outcome && !background.outcome.isFailed
      ? null
      : 'The round did not finish',
  }
}
