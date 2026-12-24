import type { KVNamespace } from '@cloudflare/workers-types'
import {
  TOOL_APPROVAL_PAYLOAD_MAX_BYTES,
  TOOL_APPROVAL_RECORD_VERSION,
} from '#shared/utils/tool-approval-policy'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  holdsSearchResultText,
  isExternalSearchToolPart,
  toSearchTextUnavailableOutput,
} from '~~/server/utils/search/persist-redaction'
import type { StashedResult } from '~~/server/utils/tool-approval/continuation'
import {
  deleteToolApprovalResult,
  getToolApprovalResult,
  toolApprovalResultIdOf,
} from '~~/server/utils/tool-approval/kv'
import type { ToolApprovalResultRecord } from '~~/server/utils/tool-approval/kv'

export interface TransientResultOwner {
  userId: number
  chatPublicId: string
  messagePublicId: string
}

export interface TransientResultEntry {
  resultId: string
  record: ToolApprovalResultRecord
}

type FinishedPart = Record<string, unknown> & {
  toolCallId: string
  output: unknown
}

function serializedBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? '').byteLength
}

function isFinishedPart(part: unknown): part is FinishedPart {
  return isExternalSearchToolPart(part)
    && part.state === 'output-available'
    && part.output !== undefined
    && typeof part.toolCallId === 'string'
}

/**
 * The KV records (`tool-approval:result:<id>`, 24 hours) that keep the page
 * text of Brave and Exa results while a reply waits for an approval or for
 * its next round. D1 keeps only the references
 * (`redactSearchToolPartsForPersistence`), and the same reply still has to
 * read what it found. An output over the record limit is left out, so the
 * model is told that its text is gone.
 */
export async function buildTransientResultStash(
  owner: TransientResultOwner,
  parts: readonly unknown[],
): Promise<TransientResultEntry[]> {
  const entries: TransientResultEntry[] = []

  for (const part of parts) {
    if (
      !isFinishedPart(part)
      || !holdsSearchResultText(part)
      || serializedBytes(part.output) > TOOL_APPROVAL_PAYLOAD_MAX_BYTES
    ) {
      continue
    }

    entries.push({
      resultId: await toolApprovalResultIdOf(
        owner.messagePublicId,
        part.toolCallId,
      ),
      record: {
        version: TOOL_APPROVAL_RECORD_VERSION,
        userId: owner.userId,
        chatPublicId: owner.chatPublicId,
        messagePublicId: owner.messagePublicId,
        toolCallId: part.toolCallId,
        isError: false,
        output: part.output,
        recordedAt: Date.now(),
      },
    })
  }

  return entries
}

/**
 * The kept outputs of a reply that goes on, keyed by tool call id. A record
 * is used only when its user, chat, message and tool call id all match. A
 * missing, foreign or unreadable one gives the model the references with a
 * note to search again, so the continuation never fails over it. A stored
 * output that still holds its text (saved before the redaction existed)
 * stays as it is.
 */
export async function loadTransientResults(input: {
  kv: KVNamespace
  owner: TransientResultOwner
  parts: readonly unknown[]
  logger: LoggerLike
}): Promise<Map<string, StashedResult>> {
  const results = new Map<string, StashedResult>()
  const parts = input.parts.filter(isFinishedPart).filter((part) => {
    return !holdsSearchResultText(part)
  })
  let loaded = 0
  let failed = 0
  let lastFailure: Record<string, string> | null = null

  for (const part of parts) {
    try {
      const record = await getToolApprovalResult(
        input.kv,
        await toolApprovalResultIdOf(
          input.owner.messagePublicId,
          part.toolCallId,
        ),
      )

      if (
        record
        && record.userId === input.owner.userId
        && record.chatPublicId === input.owner.chatPublicId
        && record.messagePublicId === input.owner.messagePublicId
        && record.toolCallId === part.toolCallId
      ) {
        results.set(part.toolCallId, {
          isError: record.isError,
          output: record.output,
        })
        loaded += 1

        continue
      }
    } catch (exception) {
      failed += 1
      lastFailure = exceptionSummary(exception)
    }

    results.set(part.toolCallId, {
      isError: false,
      output: toSearchTextUnavailableOutput(part.output),
    })
  }

  if (parts.length > 0) {
    input.logger.set({
      attributes: {
        transientResults: {
          calls: parts.length,
          loaded,
          failed,
          ...(lastFailure ?? {}),
        },
      },
    })
  }

  return results
}

/**
 * Removes the kept outputs of a reply once it finished and nothing can read
 * them again. A failure is logged with counts only and the record expires
 * within 24 hours.
 */
export async function deleteTransientResults(input: {
  kv: KVNamespace
  messagePublicId: string
  parts: readonly unknown[]
  logger: LoggerLike
}): Promise<void> {
  const toolCallIds = new Set(input.parts.filter(isFinishedPart).map((part) => {
    return part.toolCallId
  }))
  let failed = 0
  let lastFailure: Record<string, string> | null = null

  for (const toolCallId of toolCallIds) {
    try {
      await deleteToolApprovalResult(
        input.kv,
        await toolApprovalResultIdOf(input.messagePublicId, toolCallId),
      )
    } catch (exception) {
      failed += 1
      lastFailure = exceptionSummary(exception)
    }
  }

  if (failed > 0) {
    input.logger.set({
      attributes: {
        transientResults: {
          delete: 'failed',
          failed,
          ...(lastFailure ?? {}),
        },
      },
    })
  }
}
