import type { InferUIMessageChunk, UIMessage } from 'ai'
import type {
  ChatMessageMetadata,
  MessageUsage,
} from '#shared/types/message-usage.d'
import {
  TOOL_APPROVAL_DATA_PART_TYPE,
  isAwaitingApprovalToolPart,
} from '#shared/utils/tool-approval-parts'

type ReplayChunk = InferUIMessageChunk<UIMessage>

const NOT_REPLAYED_DATA_PART_TYPES: ReadonlySet<string> = new Set([
  'data-missing-files',
])

/**
 * Rebuilds a UI message stream from an already-persisted assistant message
 * so a disconnect retry (issue #263) replays the stored reply instead of
 * erroring or re-calling the model. It emits the chunk vocabulary
 * `result.toUIMessageStream` produces, so the client transport rebuilds the
 * stored parts: steps, reasoning, finished tool calls, sources, files and
 * data parts, with the usage as message metadata. Reasoning with no text
 * stays out. A part this file does not map degrades to "reload to see it",
 * never to data loss (the row is intact in D1).
 */
export function buildPersistedAssistantReplayChunks(input: {
  publicId: string
  parts: UIMessage['parts']
  sendReasoning: boolean
  usage?: MessageUsage | null
  createdAt?: string | number | Date | null
}): ReplayChunk[] {
  const messageMetadata = buildReplayMessageMetadata(input)

  return [
    {
      type: 'start',
      messageId: input.publicId,
      ...(messageMetadata ? { messageMetadata } : {}),
    },
    ...buildReplayPartChunks(input.parts, input.sendReasoning, 0),
    { type: 'finish' },
  ]
}

function buildReplayMessageMetadata(input: {
  usage?: MessageUsage | null
  createdAt?: string | number | Date | null
}): ChatMessageMetadata | undefined {
  const createdAt = input.createdAt instanceof Date
    ? input.createdAt.toISOString()
    : input.createdAt ?? undefined

  if (!input.usage && createdAt === undefined) {
    return undefined
  }

  return {
    createdAt,
    ...(input.usage ? { usage: input.usage } : {}),
  }
}

function buildReplayPartChunks(
  parts: UIMessage['parts'],
  sendReasoning: boolean,
  indexOffset: number,
): ReplayChunk[] {
  const chunks: ReplayChunk[] = []
  let isStepOpen = false

  for (const [partIndex, part] of parts.entries()) {
    const index = partIndex + indexOffset

    if (part.type === 'step-start') {
      if (isStepOpen) {
        chunks.push({ type: 'finish-step' })
      }

      chunks.push({ type: 'start-step' })
      isStepOpen = true

      continue
    }

    if (part.type === 'text') {
      const id = `replay-text-${index}`

      chunks.push(
        { type: 'text-start', id },
        { type: 'text-delta', id, delta: part.text },
        {
          type: 'text-end',
          id,
          ...(part.providerMetadata
            ? { providerMetadata: part.providerMetadata }
            : {}),
        },
      )

      continue
    }

    if (part.type === 'reasoning') {
      if (!sendReasoning || !part.text) {
        continue
      }

      const id = `replay-reasoning-${index}`

      chunks.push(
        { type: 'reasoning-start', id },
        { type: 'reasoning-delta', id, delta: part.text },
        { type: 'reasoning-end', id },
      )

      continue
    }

    if (part.type === 'source-url') {
      chunks.push({
        type: 'source-url',
        sourceId: part.sourceId,
        url: part.url,
        title: part.title,
      })

      continue
    }

    if (part.type === 'source-document') {
      chunks.push({
        type: 'source-document',
        sourceId: part.sourceId,
        mediaType: part.mediaType,
        title: part.title,
        filename: part.filename,
      })

      continue
    }

    if (part.type === 'file') {
      chunks.push({
        type: 'file',
        url: part.url,
        mediaType: part.mediaType,
      })

      continue
    }

    if (part.type === TOOL_APPROVAL_DATA_PART_TYPE) {
      chunks.push(part as ReplayChunk)

      continue
    }

    if (NOT_REPLAYED_DATA_PART_TYPES.has(part.type)) {
      continue
    }

    if (part.type.startsWith('data-')) {
      chunks.push(buildDataReplayChunk(part))

      continue
    }

    if (isAwaitingApprovalToolPart(part)) {
      chunks.push(...buildAwaitingApprovalReplayChunks(part))

      continue
    }

    chunks.push(...buildFinishedToolReplayChunks(part))
  }

  if (isStepOpen) {
    chunks.push({ type: 'finish-step' })
  }

  return chunks
}

function buildDataReplayChunk(part: UIMessage['parts'][number]): ReplayChunk {
  const record = part as unknown as {
    type: string
    id?: unknown
    data?: unknown
  }

  return {
    type: record.type,
    ...(typeof record.id === 'string' ? { id: record.id } : {}),
    data: record.data ?? null,
  } as ReplayChunk
}

/**
 * The chunks that rebuild a stored tool part whose call finished: its input,
 * then the output, the error or the denial. A call still streaming or
 * answered by an approval that is not stored as a result sends nothing.
 */
function buildFinishedToolReplayChunks(
  part: UIMessage['parts'][number],
): ReplayChunk[] {
  const record = part as unknown as {
    type: string
    toolCallId?: unknown
    toolName?: unknown
    state?: unknown
    input?: unknown
    output?: unknown
    errorText?: unknown
    title?: unknown
    providerExecuted?: unknown
    preliminary?: unknown
  }
  const isDynamic = record.type === 'dynamic-tool'
  const isStaticTool = record.type.startsWith('tool-')

  if (!isDynamic && !isStaticTool) {
    return []
  }

  const toolName = isDynamic ? record.toolName : record.type.slice(5)

  if (typeof record.toolCallId !== 'string' || typeof toolName !== 'string') {
    return []
  }

  const { toolCallId } = record
  const providerExecuted = record.providerExecuted === true
    ? { providerExecuted: true }
    : {}
  const inputChunk: ReplayChunk = {
    type: 'tool-input-available',
    toolCallId,
    toolName,
    input: record.input ?? null,
    ...(isDynamic ? { dynamic: true } : {}),
    ...providerExecuted,
    ...(typeof record.title === 'string' ? { title: record.title } : {}),
  }

  if (record.state === 'output-available') {
    return [inputChunk, {
      type: 'tool-output-available',
      toolCallId,
      output: record.output ?? null,
      ...(record.preliminary === true ? { preliminary: true } : {}),
      ...providerExecuted,
    }]
  }

  if (record.state === 'output-error') {
    return [inputChunk, {
      type: 'tool-output-error',
      toolCallId,
      errorText: typeof record.errorText === 'string'
        ? record.errorText
        : 'The tool call failed.',
      ...providerExecuted,
    }]
  }

  if (record.state === 'output-denied') {
    return [inputChunk, { type: 'tool-output-denied', toolCallId }]
  }

  return []
}

function readToolPartRecord(part: unknown): {
  toolCallId: string
  state: string
  approvalId: string | null
  output: unknown
  errorText: unknown
} | null {
  if (typeof part !== 'object' || part === null) {
    return null
  }

  const record = part as Record<string, unknown>
  const isToolPart = typeof record.type === 'string'
    && (record.type === 'dynamic-tool' || record.type.startsWith('tool-'))

  if (
    !isToolPart
    || typeof record.toolCallId !== 'string'
    || typeof record.state !== 'string'
  ) {
    return null
  }

  const approval = record.approval as { id?: unknown } | undefined

  return {
    toolCallId: record.toolCallId,
    state: record.state,
    approvalId: typeof approval?.id === 'string' ? approval.id : null,
    output: record.output,
    errorText: record.errorText,
  }
}

function buildAnsweredToolChunk(
  tool: NonNullable<ReturnType<typeof readToolPartRecord>>,
): ReplayChunk | null {
  if (tool.state === 'output-available') {
    return {
      type: 'tool-output-available',
      toolCallId: tool.toolCallId,
      output: tool.output ?? null,
    }
  }

  if (tool.state === 'output-denied') {
    return { type: 'tool-output-denied', toolCallId: tool.toolCallId }
  }

  if (tool.state === 'output-error') {
    return {
      type: 'tool-output-error',
      toolCallId: tool.toolCallId,
      errorText: typeof tool.errorText === 'string'
        ? tool.errorText
        : 'The tool call failed.',
    }
  }

  return null
}

/**
 * The replay for a request whose approvals another request already ran: the
 * client still holds the paused message with its answers, so this sends the
 * outcome of each answered call and then only the parts stored after the
 * last of them (the reply the continuation wrote), never the whole message
 * again. Parts the stored copy no longer holds as tool parts (an artifact
 * call rewritten to its reference) send nothing; a reload shows them.
 */
export function buildContinuationReplayChunks(input: {
  publicId: string
  parts: UIMessage['parts']
  answeredApprovalIds: ReadonlySet<string>
}): ReplayChunk[] {
  const chunks: ReplayChunk[] = [{
    type: 'start',
    messageId: input.publicId,
  }]
  let lastAnsweredIndex = -1

  for (const [index, part] of input.parts.entries()) {
    const tool = readToolPartRecord(part)
    const answeredData = part.type === TOOL_APPROVAL_DATA_PART_TYPE
      && input.answeredApprovalIds.has(
        String((part as { data?: { approvalId?: unknown } }).data?.approvalId),
      )

    if (answeredData) {
      lastAnsweredIndex = index

      continue
    }

    if (!tool?.approvalId || !input.answeredApprovalIds.has(tool.approvalId)) {
      continue
    }

    lastAnsweredIndex = index

    const chunk = buildAnsweredToolChunk(tool)

    if (chunk) {
      chunks.push(chunk)
    }
  }

  if (lastAnsweredIndex >= 0) {
    chunks.push(...buildReplayPartChunks(
      input.parts.slice(lastAnsweredIndex + 1),
      false,
      lastAnsweredIndex + 1,
    ))
  }

  chunks.push({ type: 'finish' })

  return chunks
}

/**
 * The chunks that rebuild a stored tool part waiting for approval: its
 * input, then the approval request with the stored approval id and reason.
 * The stored part has no signature, and the replay adds none.
 */
function buildAwaitingApprovalReplayChunks(
  part: UIMessage['parts'][number],
): ReplayChunk[] {
  const record = part as unknown as {
    type: string
    toolCallId?: unknown
    toolName?: unknown
    input?: unknown
    approval?: { id?: unknown, requestReason?: unknown }
  }
  const isDynamic = record.type === 'dynamic-tool'
  const toolName = isDynamic ? record.toolName : record.type.slice(5)
  const approvalId = record.approval?.id

  if (
    typeof record.toolCallId !== 'string'
    || typeof toolName !== 'string'
    || typeof approvalId !== 'string'
  ) {
    return []
  }

  const requestReason = record.approval?.requestReason

  return [
    {
      type: 'tool-input-available',
      toolCallId: record.toolCallId,
      toolName,
      input: record.input ?? null,
      ...(isDynamic ? { dynamic: true } : {}),
    },
    {
      type: 'tool-approval-request',
      approvalId,
      toolCallId: record.toolCallId,
      ...(typeof requestReason === 'string' ? { reason: requestReason } : {}),
    },
  ]
}
