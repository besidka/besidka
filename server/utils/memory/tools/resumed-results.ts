import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  isAccountMemoryVisible,
  listAllVisibleEntries,
  toMemoryToolEntry,
} from '~~/server/utils/memory/tools/memory-tools'
import {
  MEMORY_LIST_TOOL_NAME,
  MEMORY_READ_TOOL_NAME,
} from '~~/server/utils/memory/tools/memory-constants'
import type {
  MemoryToolContext,
  MemoryToolEntry,
} from '~~/server/utils/memory/tools/memory-tools'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import type { StashedResult } from '~~/server/utils/tool-approval/continuation'

const READ_PART_TYPES: readonly string[] = [
  `tool-${MEMORY_LIST_TOOL_NAME}`,
  `tool-${MEMORY_READ_TOOL_NAME}`,
]

export const MEMORY_TEXT_UNAVAILABLE_NOTE = 'The text of this memory entry '
  + 'is not available any more: the entry was removed, or memory is off now. '
  + 'Do not guess what it said.'

export const MEMORY_TEXT_NOT_LOADED_NOTE = 'The text of this memory entry is '
  + 'not repeated here. It is not empty. Read the entry again if you need it.'

interface StoredMemoryResult {
  toolCallId: string
  output: Record<string, unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function lacksBody(entry: unknown): entry is Record<string, unknown> {
  return isRecord(entry)
    && typeof entry.id === 'string'
    && !('body' in entry)
}

function toStoredMemoryResult(part: unknown): StoredMemoryResult | null {
  if (
    !isRecord(part)
    || typeof part.type !== 'string'
    || !READ_PART_TYPES.includes(part.type)
    || part.state !== 'output-available'
    || typeof part.toolCallId !== 'string'
    || !isRecord(part.output)
  ) {
    return null
  }

  const { entry, entries } = part.output
  const hasMissingBody = lacksBody(entry)
    || (Array.isArray(entries) && entries.some(lacksBody))

  return hasMissingBody
    ? { toolCallId: part.toolCallId, output: part.output }
    : null
}

/**
 * The `memory_read` and `memory_list` results of a paused or rounded reply
 * with their text put back, keyed by tool call id, for the model only. D1
 * keeps such a call without the text (`redactMemoryToolPartsForPersistence`),
 * so without this the model sees an entry with no text after an approval and
 * answers as if it were empty (BES-635).
 *
 * The text is read again from the user's memory under the rules of the memory
 * tools, never kept as a copy: an entry the user removed, edited or excluded
 * in the meantime is gone, new or hidden here too. An entry without a text
 * gets a note, so the model does not guess. A failed read never fails the
 * continuation.
 */
export async function loadResumedMemoryResults(input: {
  db: MemoryToolContext['db']
  userId: number
  organizationId: SpaceId
  projectId: string | null
  projectDisabled: boolean
  useAccountMemory: boolean | null
  isMemoryOn: boolean
  parts: readonly unknown[]
  logger: LoggerLike
}): Promise<Map<string, StashedResult>> {
  const results = new Map<string, StashedResult>()
  const stored = input.parts.flatMap((part) => {
    const result = toStoredMemoryResult(part)

    return result ? [result] : []
  })

  if (stored.length === 0) {
    return results
  }

  const current = new Map<string, MemoryToolEntry>()
  let missingNote = MEMORY_TEXT_UNAVAILABLE_NOTE
  let error: string | null = null

  if (input.isMemoryOn) {
    try {
      const entries = await listAllVisibleEntries({
        db: input.db,
        userId: input.userId,
        organizationId: input.organizationId,
        projectId: input.projectId,
        projectDisabled: input.projectDisabled,
        accountVisible: isAccountMemoryVisible(input),
      })

      for (const entry of entries) {
        current.set(entry.id, toMemoryToolEntry(entry))
      }
    } catch (exception) {
      missingNote = MEMORY_TEXT_NOT_LOADED_NOTE
      error = exceptionMessage(exception)
    }
  }

  let restored = 0
  let missing = 0

  function restoreEntry(entry: unknown): unknown {
    if (!lacksBody(entry)) {
      return entry
    }

    const currentEntry = current.get(entry.id as string)

    if (currentEntry) {
      restored += 1

      return currentEntry
    }

    missing += 1

    return { ...entry, note: missingNote }
  }

  for (const { toolCallId, output } of stored) {
    results.set(toolCallId, {
      isError: false,
      output: {
        ...output,
        ...('entry' in output ? { entry: restoreEntry(output.entry) } : {}),
        ...(Array.isArray(output.entries)
          ? { entries: output.entries.map(restoreEntry) }
          : {}),
      },
    })
  }

  input.logger.set({
    attributes: {
      memoryResumedResults: {
        calls: stored.length,
        restored,
        missing,
        ...(error ? { error } : {}),
      },
    },
  })

  return results
}
