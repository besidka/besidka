import { z } from 'zod'
import { MEMORY_LIMITS } from '#shared/utils/memory-policy'
import { memoryByteLength } from '#shared/utils/memory-schemas'

/**
 * The memory that everybody in a shared project has (BES-824). It goes into
 * every chat of the project in full, so all of it together has a limit.
 */
export const SHARED_MEMORY_LIMITS = {
  maxEntries: 100,
  maxTotalChars: 20_000,
  maxTitleChars: MEMORY_LIMITS.maxTitleChars,
  maxBodyBytes: MEMORY_LIMITS.maxBodyBytes,
  maxEntriesPerRequest: 20,
} as const

const SINGLE_LINE_PATTERN = /^[^\r\n]*$/
const NULL_CHARACTER = String.fromCharCode(0)

function hasNoNullCharacter(value: string): boolean {
  return !value.includes(NULL_CHARACTER)
}

export const sharedMemoryEntrySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Enter a title')
    .max(SHARED_MEMORY_LIMITS.maxTitleChars)
    .refine(value => SINGLE_LINE_PATTERN.test(value), {
      message: 'Title must be a single line',
    })
    .refine(hasNoNullCharacter),
  body: z
    .string()
    .trim()
    .min(1, 'Enter the text')
    .refine((value) => {
      return memoryByteLength(value) <= SHARED_MEMORY_LIMITS.maxBodyBytes
    }, { message: 'The text is too long' })
    .refine(hasNoNullCharacter),
})

export type SharedMemoryInput = z.infer<typeof sharedMemoryEntrySchema>

/** Characters as SQLite counts them with `length()`. */
export function countSharedMemoryChars(entry: SharedMemoryInput): number {
  return Array.from(entry.title).length + Array.from(entry.body).length
}
