import type { UIMessage } from 'ai'
import type { ImageGenerationReady } from '#shared/types/image-generation.d'
import type {
  ModelContextOmissionReason,
  ModelContextOmittedFile,
} from '#shared/types/model-context.d'
import type { AiImageMarking } from '~~/server/utils/ai/image-provenance'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  extractLocalFileStorageKey,
  getPreferredFileExtension,
  isSafeFileStorageKey,
  markUrlAsGeneratedFile,
  normalizeMediaType,
} from '#shared/utils/files'
import { validateGeneratedImage } from '~~/server/utils/ai/image-generation'
import { markAiGeneratedImage } from '~~/server/utils/ai/image-provenance'
import {
  getPersistedImageGenerationFailureText,
  isPersistedImageGenerationFailureText,
} from '~~/server/utils/ai/image-generation-errors'
import {
  getGatewayGeneratedImageFailureText,
  getPersistedOversizedResponseFailureText,
  isPersistedEmptyAnswerFailureText,
  isPersistedOversizedResponseFailureText,
} from '#shared/utils/chat-failure-text'
import {
  OFFICE_TEXT_INLINE_MAX_BYTES,
  WORKBOOK_MAP_TEXT_VERSION,
  isOfficeMediaType,
} from '#shared/utils/office-files'
import { isBuiltinCommandMessage } from '#shared/utils/builtin-commands'
import type {
  CodeExecutionSkipReason,
  DataCodeExecutionFilesPart,
} from '#shared/utils/code-execution'
import {
  CODE_EXECUTION_FILES_PART_TYPE,
  CODE_EXECUTION_PART_TYPE,
  getCodeExecutionSkipReasonText,
} from '#shared/utils/code-execution'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  CARRIED_FILES_MAX_BYTES,
  CARRIED_FILES_MAX_COUNT,
  CARRIED_FILES_MAX_PREVIOUS_USER_MESSAGES,
  CARRIED_TEXT_FILE_MAX_BYTES,
  REQUEST_FILES_MAX_BYTES,
} from '~~/server/utils/files/file-governance'
import { persistFile } from '~~/server/utils/files/persist-file'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'

export interface NormalizeAssistantMessagePartsInput {
  parts: UIMessage['parts']
  providerId: string
  chatId: string
  userId: number
  logger: LoggerLike
  requestedTools?: string[]
  streamErrorText?: string
}

export interface ModelContextFileOptions {
  fileSizesByStorageKey?: ReadonlyMap<string, number>
  officeTextBytesByStorageKey?: ReadonlyMap<string, number>
  spreadsheetTextVersionsByStorageKey?: ReadonlyMap<string, number>
  canCarryMediaType?: (mediaType: string) => boolean
  generatedFilesByStorageKey?: ReadonlyMap<string, ModelContextGeneratedFile>
}

/**
 * A file an earlier assistant reply made, owned by the user and stored with
 * `source: 'assistant'`: the id the model passes to tools that take a file.
 */
export interface ModelContextGeneratedFile {
  id: string
  name: string
}

/**
 * A spreadsheet carried from an earlier message whose workbook map is sent
 * as structure plus the values that fit in `CARRIED_TEXT_FILE_MAX_BYTES`.
 */
export interface CarriedStructureOnlyFile {
  messageId: string
  storageKey: string
}

export interface ModelContextMessages {
  messages: UIMessage[]
  omittedFiles: ModelContextOmittedFile[]
  structureOnlyFiles: CarriedStructureOnlyFile[]
}

interface CarriedFileSelection {
  carriedFileParts: ReadonlySet<MessagePart>
  omittedFiles: ModelContextOmittedFile[]
  structureOnlyFiles: CarriedStructureOnlyFile[]
}

type MessagePart = UIMessage['parts'][number]
type FileMessagePart = Extract<MessagePart, { type: 'file' }>

const omittedFilePrefix = 'Previously attached file omitted from model context'
const generatedFilePrefix = 'Generated file saved in the user file library'
const generatedFilesLinePrefix = 'Files made in this reply'
const generatedFilesLineMax = 20
const skippedRunCodeFilesLinePrefix = 'Files from Run code that were NOT '
  + 'saved in this reply, so they are not in the user\'s library'
const skippedRunCodeFilesLineMax = 20
const generatedFilesLineNameMax = 80
const maxGeneratedImageBytes = 10 * 1024 * 1024
const maxGeneratedImageFileNameLength = 120
const safeGeneratedImageFileIdPattern = /^[A-Za-z0-9_-]{1,128}$/
const generatedImageMediaTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

export function sanitizeMessagesForModelContext(
  messages: UIMessage[],
  options: ModelContextFileOptions = {},
): UIMessage[] {
  return buildModelContextMessages(messages, options).messages
}

/**
 * The messages a model sees, text and carried files only. The messages of a
 * built-in command (the user's `/cost` and the report Besidka wrote back)
 * never reach a model, so a later turn cannot read a report as its own.
 */
export function buildModelContextMessages(
  messages: UIMessage[],
  options: ModelContextFileOptions = {},
): ModelContextMessages {
  const sanitizedMessages: UIMessage[] = []
  const latestUserMessage = findLatestUserMessage(messages)
  const {
    carriedFileParts,
    omittedFiles,
    structureOnlyFiles,
  } = selectCarriedFileParts(messages, options)

  for (const message of messages) {
    if (!Array.isArray(message.parts)) {
      sanitizedMessages.push(message)
      continue
    }

    if (isBuiltinCommandMessage(message)) {
      continue
    }

    const sanitizedParts = sanitizeMessageParts(
      message,
      message === latestUserMessage,
      carriedFileParts,
      options.generatedFilesByStorageKey,
    )

    if (sanitizedParts.length === 0) {
      continue
    }

    sanitizedMessages.push({
      id: message.id,
      role: message.role,
      parts: sanitizedParts,
    })
  }

  return {
    messages: sanitizedMessages,
    omittedFiles,
    structureOnlyFiles,
  }
}

/**
 * Storage keys whose sizes the caller must look up before calling
 * `sanitizeMessagesForModelContext`: the latest user message's files plus the
 * files of the earlier user messages inside the carry-over window.
 */
export function getModelContextFileStorageKeys(
  messages: UIMessage[],
): string[] {
  const storageKeys = new Set<string>()
  const latestUserMessage = findLatestUserMessage(messages)
  const candidateMessages = latestUserMessage
    ? [latestUserMessage, ...getCarryOverWindowMessages(messages)]
    : []

  for (const message of candidateMessages) {
    for (const part of getUserFileParts(message)) {
      const storageKey = extractLocalFileStorageKey(part.url)

      if (storageKey) {
        storageKeys.add(storageKey)
      }
    }
  }

  return [...storageKeys]
}

function getUserFileParts(message: UIMessage): FileMessagePart[] {
  if (message.role !== 'user' || !Array.isArray(message.parts)) {
    return []
  }

  return message.parts.filter((part): part is FileMessagePart => {
    return part.type === 'file'
  })
}

function getPreviousUserMessages(
  messages: UIMessage[],
  limit: number,
): UIMessage[] {
  const latestUserMessage = findLatestUserMessage(messages)
  const previousUserMessages: UIMessage[] = []

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]

    if (previousUserMessages.length >= limit) {
      break
    }

    if (message?.role === 'user' && message !== latestUserMessage) {
      previousUserMessages.push(message)
    }
  }

  return previousUserMessages
}

function getCarryOverWindowMessages(messages: UIMessage[]): UIMessage[] {
  return getPreviousUserMessages(
    messages,
    CARRIED_FILES_MAX_PREVIOUS_USER_MESSAGES,
  )
}

function getJustExitedWindowMessage(
  messages: UIMessage[],
): UIMessage | undefined {
  return getPreviousUserMessages(
    messages,
    CARRIED_FILES_MAX_PREVIOUS_USER_MESSAGES + 1,
  )[CARRIED_FILES_MAX_PREVIOUS_USER_MESSAGES]
}

function toOmittedFile(
  part: FileMessagePart,
  reason: ModelContextOmissionReason,
): ModelContextOmittedFile {
  return {
    filename: part.filename?.trim() || undefined,
    mediaType: part.mediaType,
    reason,
  }
}

/**
 * What an earlier file costs against the carry budget. A spreadsheet whose
 * text is or may become a workbook map (a version 1 text is upgraded during
 * the send) is charged a fixed `CARRIED_TEXT_FILE_MAX_BYTES` and sent
 * structure-only, fitted to that size at conversion; a map larger than the
 * per-file inline cap is not carried. Any other text file over the carry
 * cap is not carried.
 */
function carriedCharge(
  part: FileMessagePart,
  size: number,
  textVersion: number | undefined,
): { bytes: number, isStructureOnly: boolean } | null {
  if (textVersion !== undefined) {
    const mayBeMap = textVersion >= WORKBOOK_MAP_TEXT_VERSION
      || size <= CARRIED_TEXT_FILE_MAX_BYTES

    if (!mayBeMap || size > OFFICE_TEXT_INLINE_MAX_BYTES) {
      return null
    }

    const isFixed = size > CARRIED_TEXT_FILE_MAX_BYTES
      || textVersion < WORKBOOK_MAP_TEXT_VERSION

    return {
      bytes: isFixed ? CARRIED_TEXT_FILE_MAX_BYTES : size,
      isStructureOnly: true,
    }
  }

  const isText = isTextMediaType(part.mediaType)
    || isOfficeMediaType(part.mediaType)

  if (isText && size > CARRIED_TEXT_FILE_MAX_BYTES) {
    return null
  }

  return { bytes: size, isStructureOnly: false }
}

function selectCarriedFileParts(
  messages: UIMessage[],
  options: ModelContextFileOptions,
): CarriedFileSelection {
  const carriedFileParts = new Set<MessagePart>()
  const omittedFiles: ModelContextOmittedFile[] = []
  const structureOnlyFiles: CarriedStructureOnlyFile[] = []
  const latestUserMessage = findLatestUserMessage(messages)
  const { canCarryMediaType } = options
  const fileSizesByStorageKey = getEffectiveFileSizes(options)

  if (!latestUserMessage) {
    return { carriedFileParts, omittedFiles, structureOnlyFiles }
  }

  const windowMessages = getCarryOverWindowMessages(messages)

  if (!canCarryMediaType) {
    for (const message of windowMessages) {
      for (const part of getUserFileParts(message)) {
        omittedFiles.push(toOmittedFile(part, 'gateway-no-carry'))
      }
    }

    return { carriedFileParts, omittedFiles, structureOnlyFiles }
  }

  if (fileSizesByStorageKey && fileSizesByStorageKey.size > 0) {
    let remainingCount = CARRIED_FILES_MAX_COUNT
    let remainingBytes = Math.min(
      CARRIED_FILES_MAX_BYTES,
      Math.max(
        0,
        REQUEST_FILES_MAX_BYTES - sumKnownFileBytes(
          getUserFileParts(latestUserMessage),
          fileSizesByStorageKey,
        ),
      ),
    )

    for (const message of windowMessages) {
      for (const part of getUserFileParts(message)) {
        const storageKey = extractLocalFileStorageKey(part.url)
        const size = storageKey
          ? fileSizesByStorageKey.get(storageKey)
          : undefined

        if (size === undefined) {
          continue
        }

        if (!canCarryMediaType(part.mediaType)) {
          omittedFiles.push(toOmittedFile(part, 'unsupported-by-model'))
          continue
        }

        const hasOfficeText = !!storageKey
          && !!options.officeTextBytesByStorageKey?.has(storageKey)

        if (isOfficeMediaType(part.mediaType) && !hasOfficeText) {
          omittedFiles.push(toOmittedFile(part, 'unsupported-by-model'))
          continue
        }

        const charge = carriedCharge(
          part,
          size,
          storageKey
            ? options.spreadsheetTextVersionsByStorageKey?.get(storageKey)
            : undefined,
        )

        if (
          remainingCount < 1
          || charge === null
          || charge.bytes > remainingBytes
        ) {
          omittedFiles.push(toOmittedFile(part, 'over-limit'))
          continue
        }

        carriedFileParts.add(part)
        remainingCount -= 1
        remainingBytes -= charge.bytes

        if (charge.isStructureOnly && storageKey) {
          structureOnlyFiles.push({ messageId: message.id, storageKey })
        }
      }
    }
  }

  const justExitedMessage = getJustExitedWindowMessage(messages)

  if (justExitedMessage) {
    for (const part of getUserFileParts(justExitedMessage)) {
      if (canCarryMediaType(part.mediaType)) {
        omittedFiles.push(toOmittedFile(part, 'outside-window'))
      }
    }
  }

  return { carriedFileParts, omittedFiles, structureOnlyFiles }
}

/**
 * An Office file reaches the model as its extracted text, so the carry-over
 * budgets count the text bytes instead of the size of the file.
 */
function getEffectiveFileSizes(
  options: ModelContextFileOptions,
): ReadonlyMap<string, number> | undefined {
  const { fileSizesByStorageKey, officeTextBytesByStorageKey } = options

  if (!fileSizesByStorageKey || !officeTextBytesByStorageKey) {
    return fileSizesByStorageKey
  }

  const sizes = new Map(fileSizesByStorageKey)

  for (const [storageKey, textBytes] of officeTextBytesByStorageKey) {
    if (sizes.has(storageKey)) {
      sizes.set(storageKey, textBytes)
    }
  }

  return sizes
}

function sumKnownFileBytes(
  fileParts: FileMessagePart[],
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  let totalBytes = 0

  for (const part of fileParts) {
    const storageKey = extractLocalFileStorageKey(part.url)
    const knownSize = storageKey
      ? fileSizesByStorageKey.get(storageKey)
      : undefined

    totalBytes += knownSize ?? estimateDataUrlBytes(part.url)
  }

  return totalBytes
}

function estimateDataUrlBytes(url: string): number {
  const commaIndex = url.indexOf(',')

  if (!url.startsWith('data:') || commaIndex === -1) {
    return 0
  }

  const payloadLength = url.length - commaIndex - 1
  const isBase64 = url.slice(0, commaIndex).endsWith(';base64')

  return isBase64 ? Math.ceil(payloadLength * 3 / 4) : payloadLength
}

function isTextMediaType(mediaType: string): boolean {
  return normalizeMediaType(mediaType).startsWith('text/')
}

function findLatestUserMessage(messages: UIMessage[]): UIMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]

    if (message?.role === 'user') {
      return message
    }
  }

  return null
}

/**
 * A persisted image-generation or empty-answer failure notice is dropped
 * from an assistant message here so it never re-enters the model's context
 * on a later turn (see `isPersistedImageGenerationFailureText` and
 * `isPersistedEmptyAnswerFailureText`) — the user still sees it in the
 * chat, since only the model-facing copy of the message is sanitized.
 */
function sanitizeMessageParts(
  message: UIMessage,
  isLatestUserMessage: boolean,
  carriedFileParts: ReadonlySet<MessagePart>,
  generatedFilesByStorageKey?: ReadonlyMap<string, ModelContextGeneratedFile>,
): UIMessage['parts'] {
  const sanitizedParts: UIMessage['parts'] = []
  const generatedFiles: ModelContextGeneratedFile[] = []
  const runCodeLine = message.role === 'assistant'
    ? getRunCodeRunsLine(message.parts)
    : null

  for (const part of message.parts) {
    if (part.type === CODE_EXECUTION_PART_TYPE) {
      if (runCodeLine && !sanitizedParts.includes(runCodeLine)) {
        sanitizedParts.push(runCodeLine)
      }

      continue
    }

    if (part.type === 'text') {
      if (
        message.role === 'assistant'
        && (
          isPersistedImageGenerationFailureText(part.text)
          || isPersistedEmptyAnswerFailureText(part.text)
          || isPersistedOversizedResponseFailureText(part.text)
        )
      ) {
        continue
      }

      sanitizedParts.push({
        type: 'text',
        text: part.text,
      })
      continue
    }

    if (
      part.type === CODE_EXECUTION_FILES_PART_TYPE
      && message.role === 'assistant'
    ) {
      const line = getSkippedRunCodeFilesLine(part)

      if (line) {
        sanitizedParts.push({ type: 'text', text: line })
      }

      continue
    }

    if (part.type === 'file' && message.role === 'assistant') {
      sanitizedParts.push({
        type: 'text',
        text: getGeneratedFileText(part),
      })

      const storageKey = extractLocalFileStorageKey(part.url)
      const generatedFile = storageKey
        ? generatedFilesByStorageKey?.get(storageKey)
        : undefined

      if (generatedFile) {
        generatedFiles.push(generatedFile)
      }

      continue
    }

    if (part.type !== 'file' || message.role !== 'user') {
      continue
    }

    if (isLatestUserMessage || carriedFileParts.has(part)) {
      sanitizedParts.push({
        type: 'file',
        mediaType: part.mediaType,
        filename: part.filename,
        url: part.url,
      })
      continue
    }

    sanitizedParts.push({
      type: 'text',
      text: getOmittedFileText(part),
    })
  }

  if (generatedFiles.length > 0) {
    sanitizedParts.push({
      type: 'text',
      text: getGeneratedFilesLine(generatedFiles),
    })
  }

  return sanitizedParts
}

const runCodeRunsLinePrefix = 'Run code ran in this reply'

/**
 * Tells a later turn that a reply really ran code in the provider's
 * sandbox. The sanitizer drops tool parts, so without this line a model
 * that reads its own "I used code" next to no tool call decides it made the
 * runs up and tells the user its files may not exist (owner report,
 * 2026-12-10). Built from the stored parts only, so it never shifts the
 * prompt cache.
 */
function getRunCodeRunsLine(
  parts: UIMessage['parts'],
): Extract<MessagePart, { type: 'text' }> | null {
  const runs = parts.filter((part) => {
    return part.type === CODE_EXECUTION_PART_TYPE
  })

  if (runs.length === 0) {
    return null
  }

  const failed = runs.filter((part) => {
    return (part as { state?: unknown }).state === 'output-error'
  }).length
  const counted = `${runs.length} ${runs.length === 1 ? 'run' : 'runs'}`
  const failedText = failed === 0
    ? ''
    : failed === runs.length
      ? ', all failed'
      : `, ${failed} failed`

  return {
    type: 'text',
    text: `${runCodeRunsLinePrefix} (${counted} in the provider's sandbox`
      + `${failedText}). Files it saved are listed in this reply with their `
      + 'file_id.',
  }
}

function toModelLineName(value: string): string {
  return [...value]
    .map((character) => {
      const code = character.charCodeAt(0)

      return code < 32 || code === 127 || '()'.includes(character)
        ? ' '
        : character
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, generatedFilesLineNameMax)
}

/**
 * The one line that tells the model the id of each file an earlier reply
 * made, because the sanitizer drops the file parts and the ids with them.
 * Model-bound only: stored parts, shares and MCP never see it.
 */
function getGeneratedFilesLine(files: ModelContextGeneratedFile[]): string {
  const entries = files.slice(0, generatedFilesLineMax).map((file) => {
    const name = toModelLineName(file.name)

    return `${name || 'file'} (file_id: ${file.id})`
  })

  return `${generatedFilesLinePrefix}: ${entries.join(', ')}`
}

/**
 * Tells a later turn which Run code files of a reply were not saved and
 * why, so the model does not look for them or claim they exist. The text
 * is built from the stored part only, so it never shifts the prompt cache.
 */
function getSkippedRunCodeFilesLine(part: MessagePart): string | null {
  const data = (part as { data?: unknown }).data as
    | Partial<DataCodeExecutionFilesPart['data']>
    | undefined
  const skipped = Array.isArray(data?.skipped) ? data.skipped : []

  if (skipped.length === 0) {
    return null
  }

  const entries = skipped
    .slice(0, skippedRunCodeFilesLineMax)
    .map((file) => {
      const name = typeof file?.filename === 'string'
        ? toModelLineName(file.filename)
        : ''
      const reason = getCodeExecutionSkipReasonText(
        file?.reason as CodeExecutionSkipReason,
      )
        .replace(/^file not saved: /, '')

      return `${name || 'file'} (${reason})`
    })
  const more = skipped.length > skippedRunCodeFilesLineMax
    ? `, and ${skipped.length - skippedRunCodeFilesLineMax} more`
    : ''

  return `${skippedRunCodeFilesLinePrefix}: ${entries.join(', ')}${more}`
}

function getGeneratedFileText(part: UIMessage['parts'][number]): string {
  if (part.type !== 'file') {
    return `${generatedFilePrefix}.`
  }

  const filename = part.filename?.trim()

  if (!filename) {
    return `${generatedFilePrefix} (${part.mediaType}).`
  }

  return `${generatedFilePrefix}: ${filename} (${part.mediaType}).`
}

/**
 * A provider/model-level failure (for example an invalid API key
 * discovered when the underlying language model call is actually made)
 * never reaches the generate_image tool, so it produces no
 * tool-generate_image part for normalizeGeneratedImageToolParts to convert
 * to visible text, and the persisted assistant message would otherwise end
 * up with an empty parts array and no indication anything went wrong.
 */
function getImageGenerationStreamFailure(
  normalizedParts: UIMessage['parts'],
  input: NormalizeAssistantMessagePartsInput,
): UIMessage['parts'] | null {
  if (
    normalizedParts.length > 0
    || !input.streamErrorText
    || !input.requestedTools?.includes('image_generation')
  ) {
    return null
  }

  input.logger.set({
    imageGeneration: {
      status: 'failed',
    },
    attributes: {
      imageGeneration: {
        provider: input.providerId,
        errorCode: 'image-generation-stream-error',
      },
    },
  })

  return [{
    type: 'text',
    text: getPersistedImageGenerationFailureText(input.streamErrorText),
  }]
}

function getOmittedFileText(part: UIMessage['parts'][number]): string {
  if (part.type !== 'file') {
    return omittedFilePrefix
  }

  const filename = part.filename?.trim()

  if (!filename) {
    return `${omittedFilePrefix}.`
  }

  return `${omittedFilePrefix}: ${filename}.`
}

/**
 * @TODO Assistant file persistence implementation:
 * 1. Detect assistant file parts (`part.type === 'file'`).
 * 2. Resolve bytes from `data:` URLs or provider URLs with strict limits.
 * 3. Persist each valid file via `persistFile(...)` with:
 *    - `source: 'assistant'`
 *    - `originProvider: input.providerId`
 *    - `originMessageId` set after assistant message row exists
 * 4. Rewrite part URLs to `/files/<storageKey>`.
 * 5. Keep assistant text response successful on partial file failures:
 *    skip failed files, emit warning context/event, store valid rewrites.
 */
export async function normalizeAssistantMessagePartsForPersistence(
  input: NormalizeAssistantMessagePartsInput,
): Promise<UIMessage['parts']> {
  const normalizedParts = await normalizeGeneratedImageToolParts(input)
  const imageGenerationStreamFailureParts = getImageGenerationStreamFailure(
    normalizedParts,
    input,
  )

  if (imageGenerationStreamFailureParts) {
    return imageGenerationStreamFailureParts
  }

  const assistantFileParts = normalizedParts.filter((part) => {
    return part.type === 'file' && !part.url.startsWith('/files/')
  })

  if (assistantFileParts.length === 0) {
    return normalizedParts
  }

  const isPersistenceEnabled = useRuntimeConfig().enableAssistantFilePersistence
    === true

  input.logger.set({
    assistantFiles: {
      action: isPersistenceEnabled
        ? 'stub-not-implemented'
        : 'skipped-feature-disabled',
      count: assistantFileParts.length,
      chatId: input.chatId,
      userId: input.userId,
    },
    attributes: {
      assistantFiles: {
        providerId: input.providerId,
      },
    },
  })

  return normalizedParts
}

export interface PersistGatewayImageOutputInput {
  parts: UIMessage['parts']
  userId: number
  organizationId: SpaceId
  chatId: string
  gatewayId: string
  modelId: string
  googleDerived?: boolean
  logger: LoggerLike
}

export interface PersistGatewayImageOutputResult {
  parts: UIMessage['parts']
  fileIds: string[]
}

const gatewayGeneratedImageFailureText = getGatewayGeneratedImageFailureText()
const gatewayNonImageFileFailureText
  = 'The model returned a file this app does not yet support saving.'
/**
 * Base64 expands raw bytes by ~4/3 — this bounds the encoded string length
 * itself so an oversized inline image is rejected before `atob()` ever
 * decodes it into memory, not after. Decoding first and checking
 * `maxGeneratedImageBytes` only in `validateGeneratedImage()` would let an
 * arbitrarily large payload from a gateway-routed model fully materialize
 * in Worker memory before being rejected.
 */
const maxGeneratedImageBase64Length = Math.ceil(
  maxGeneratedImageBytes / 3,
) * 4
/**
 * A model producing more than a handful of images in one turn is already
 * anomalous (direct-provider generation only ever allows one per tool call,
 * enforced by a forced `toolChoice`) — this bounds the total decode/R2-write
 * work a single assistant response can trigger, independent of the
 * per-image size bound above.
 */
const maxGatewayGeneratedImagePartsPerMessage = 4

/**
 * Gateway image output (OpenRouter's `modalities` request param, Vercel's
 * Gemini `*-image` models) has no tool wrapper the way direct-provider image
 * generation does — it arrives as a plain `file` UI part carrying a raw
 * `data:` URL, straight from the AI SDK's own file-chunk-to-UI-part mapping.
 * Left alone, that inline base64 blob would land verbatim in the persisted
 * `messages.parts` JSON column — unbounded row growth, no R2 offload, no
 * `files` table record, no storage-quota accounting.
 *
 * This runs unconditionally for every gateway send's assistant response
 * (never gated on `requestedTools` including `image_generation`): an
 * inline-image `file` part can only ever originate from the model's own
 * output on an assistant message, so there is no legitimate case where one
 * should be left unpersisted. It runs BEFORE
 * `normalizeAssistantMessagePartsForPersistence`, which is deliberately left
 * untouched — by the time that function's `assistantFileParts` filter looks
 * for parts whose URL isn't already `/files/`-prefixed, this step has
 * already rewritten every gateway-generated image part, so the
 * `enableAssistantFilePersistence` stub (for the unrelated, still-unbuilt
 * general assistant-file-persistence feature) never even sees them.
 *
 * `originProvider` is set to the same `telemetryProviderId` the call site
 * already threads through everything else (`'openrouter'`/`'vercel-gateway'`
 * — `keyProviderIdForGateway(gatewayId)`, not the bare `GatewayId`), so the
 * existing `originMessageId`-linking `UPDATE ... WHERE originProvider = ...`
 * in `index.post.ts` matches these rows the same way it already matches
 * direct-provider generated files.
 *
 * Bounded by `maxGeneratedImageBase64Length` (per-image size, checked before
 * decode) and `maxGatewayGeneratedImagePartsPerMessage` (image count per
 * response) so a hostile or misbehaving upstream model can't force
 * unbounded decode/R2-write work from a single request. A non-image `data:`
 * URL file part (e.g. audio, if a gateway model ever emits one) is replaced
 * with a failure-text placeholder rather than left to fall through to
 * `normalizeAssistantMessagePartsForPersistence`'s general-file-persistence
 * stub, which only logs and otherwise passes an inline blob through
 * unmodified — see `docs/providers/gateways.md`'s "Gateway image
 * generation" section for the one deliberately-undone piece: unlike
 * direct-provider generation,
 * this path does not acquire `acquireImageGenerationLease` before running,
 * since the image here has already been generated (and billed on the
 * user's own key) by the time this function sees it — rejecting the save
 * would discard something the user already paid for. Left as an explicit,
 * disclosed gap rather than silently deciding that trade-off.
 *
 * See `reconstructGeneratedImageParts` in
 * `reconstruct-generated-image-parts.ts` for the read-path half of this: a
 * persisted gateway-origin file must never be reconstructed into a
 * `tool-generate_image` part, since the client's `getGenerateImageOutput()`
 * only recognizes the direct providers `getImageGenerationProviders()`
 * returns and would silently drop anything else, making the image disappear
 * on reload.
 *
 * `@ai-sdk/google`'s installed `dist/index.js` (the `inlineData` branch)
 * emits a distinct `reasoning-file` chunk type — instead of `file` —
 * whenever Gemini marks the content part `thought: true`. Requesting a
 * `*-image` model (e.g. `google/gemini-3.1-flash-image`) through the Vercel
 * gateway with reasoning enabled can produce one or more of these
 * intermediate THOUGHT images alongside the real delivered `file` image in
 * the same turn, carrying the exact same inline `data:` URL shape. A
 * `reasoning-file` image is never persisted, never rewritten to a `/files/`
 * URL, and never counted toward `maxGatewayGeneratedImagePartsPerMessage`
 * whenever the response also carries at least one genuine `file` image —
 * the client has no way to tell a draft apart from the answer, and a FIFO
 * cap must never spend its slots on drafts instead of the delivered image.
 * When Gemini surfaces no `file` image at all for the turn, the last
 * `reasoning-file` image is promoted to the delivered answer instead
 * (persisted as a `file`, exactly like the direct-provider path below),
 * since that is sometimes the only image the model ever marks non-thought.
 * See `getDroppedThoughtImagePartIndexes` for the exact selection rule.
 * Before this was handled, every `reasoning-file` image part reached the
 * same persistence path as `file` unconditionally, so the raw base64 blob
 * (1.5-3 MB is typical) could exceed D1's documented 2,000,000-byte max
 * string/row/BLOB size (https://developers.cloudflare.com/d1/platform/limits/)
 * and throw `message-persist-failed` with no diagnosable cause, or silently
 * let a thought image win the FIFO cap over the real answer.
 *
 * `stripUndeliveredInlineDataParts()` further below is the last-line
 * defensive net for this same class of bug: it runs immediately before the
 * `messages` insert in `index.post.ts` and replaces any part still carrying
 * an inline `data:` URL, whatever its `type`, with the same failure text
 * this function already uses — so a future gateway/provider chunk shape
 * neither function recognizes yet can never repeat the same D1 failure.
 */
function isInlineDataImagePart(
  part: UIMessage['parts'][number],
): part is Extract<
  UIMessage['parts'][number],
  { type: 'file' | 'reasoning-file' }
> {
  return (part.type === 'file' || part.type === 'reasoning-file')
    && part.url.startsWith('data:')
    && part.mediaType.startsWith('image/')
}

/**
 * A `reasoning-file` image is dropped whenever the same response also
 * carries a genuine `file` image, whatever the order the model emitted
 * them in. When no `file` image exists at all, the last `reasoning-file`
 * image is kept (promoted to the delivered answer by the caller) and every
 * earlier one is dropped. The returned indexes are never persisted, never
 * counted toward `maxGatewayGeneratedImagePartsPerMessage`, and never left
 * inline in the final result.
 */
function getDroppedThoughtImagePartIndexes(
  parts: UIMessage['parts'],
): Set<number> {
  const droppedIndexes = new Set<number>()
  const hasDeliveredFileImagePart = parts.some((part) => {
    return part.type === 'file' && isInlineDataImagePart(part)
  })

  let lastReasoningFileImagePartIndex = -1

  parts.forEach((part, index) => {
    if (part.type === 'reasoning-file' && isInlineDataImagePart(part)) {
      lastReasoningFileImagePartIndex = index
    }
  })

  parts.forEach((part, index) => {
    if (part.type !== 'reasoning-file' || !isInlineDataImagePart(part)) {
      return
    }

    if (
      hasDeliveredFileImagePart
      || index !== lastReasoningFileImagePartIndex
    ) {
      droppedIndexes.add(index)
    }
  })

  return droppedIndexes
}

export async function persistGatewayGeneratedImageParts(
  input: PersistGatewayImageOutputInput,
): Promise<PersistGatewayImageOutputResult> {
  const fileIds: string[] = []
  const persistedParts: UIMessage['parts'] = []
  const provenanceMarkings: AiImageMarking[] = []
  let hasGeneratedImagePart = false
  let processedImagePartCount = 0
  const droppedThoughtImagePartIndexes = getDroppedThoughtImagePartIndexes(
    input.parts,
  )

  for (const [index, part] of input.parts.entries()) {
    if (droppedThoughtImagePartIndexes.has(index)) {
      hasGeneratedImagePart = true
      continue
    }

    if (
      (part.type !== 'file' && part.type !== 'reasoning-file')
      || !part.url.startsWith('data:')
    ) {
      persistedParts.push(part)
      continue
    }

    if (!part.mediaType.startsWith('image/')) {
      hasGeneratedImagePart = true
      persistedParts.push({
        type: 'text',
        text: gatewayNonImageFileFailureText,
      })
      continue
    }

    hasGeneratedImagePart = true

    if (processedImagePartCount >= maxGatewayGeneratedImagePartsPerMessage) {
      persistedParts.push({
        type: 'text',
        text: gatewayGeneratedImageFailureText,
      })
      continue
    }

    processedImagePartCount += 1

    const decodedImage = decodeBase64DataUrl(part.url)

    if (!decodedImage) {
      persistedParts.push({
        type: 'text',
        text: gatewayGeneratedImageFailureText,
      })
      continue
    }

    try {
      const validatedImage = validateGeneratedImage(
        decodedImage,
        part.mediaType,
      )
      const markedImage = markAiGeneratedImage({
        data: validatedImage.data,
        mediaType: validatedImage.mediaType,
        model: input.modelId,
        isEdit: false,
        maxBytes: maxGeneratedImageBytes,
      })
      const persistedFile = await persistFile({
        userId: input.userId,
        organizationId: input.organizationId,
        fileName: buildGatewayGeneratedImageFileName(
          validatedImage.mediaType,
        ),
        mediaType: validatedImage.mediaType,
        fileData: markedImage.data,
        source: 'assistant',
        originProvider: input.gatewayId,
        originModel: input.modelId,
        googleDerivedAt: input.googleDerived ? new Date() : null,
        logger: input.logger,
      })

      provenanceMarkings.push(markedImage.marking)

      fileIds.push(persistedFile.id)

      persistedParts.push({
        type: 'file',
        mediaType: persistedFile.type,
        filename: persistedFile.name,
        url: markUrlAsGeneratedFile(`/files/${persistedFile.storageKey}`),
      })
    } catch (exception) {
      input.logger.set({
        assistantFiles: {
          action: 'gateway-image-persist-failed',
          chatId: input.chatId,
          userId: input.userId,
        },
        attributes: {
          assistantFiles: {
            providerId: input.gatewayId,
            error: exceptionMessage(exception),
          },
        },
      })

      persistedParts.push({
        type: 'text',
        text: gatewayGeneratedImageFailureText,
      })
    }
  }

  if (provenanceMarkings.length > 0) {
    input.logger.set({
      attributes: {
        assistantFiles: {
          provenance: provenanceMarkings,
        },
      },
    })
  }

  return {
    parts: hasGeneratedImagePart ? persistedParts : input.parts,
    fileIds,
  }
}

const maxPersistedAssistantPartsBytes = 1_500_000

/**
 * The last-line defensive net against a `messages` insert exceeding D1's
 * documented 2,000,000-byte max string/row size
 * (https://developers.cloudflare.com/d1/platform/limits/). It runs
 * immediately before the insert in `index.post.ts`, after
 * `persistGatewayGeneratedImageParts` and
 * `normalizeAssistantMessagePartsForPersistence` have already had a chance
 * to rewrite every known inline-`data:` part into a small `/files/...`
 * reference or a short failure notice. Any part still carrying an inline
 * `data:` URL at this point — from a chunk shape neither of those functions
 * recognizes yet — is replaced with the same failure text
 * `persistGatewayGeneratedImageParts` already uses, rather than risking a
 * repeat of the `message-persist-failed` incident that motivated this guard.
 * The byte estimate below is UTF-8 encoded length, not `.length` (character
 * count) — this app has non-Latin-script users, where a JS string's
 * `.length` under-counts real byte size. If what's left is still over
 * budget after that replacement — large reasoning text or tool output can
 * in principle add up too, not just inline images — the whole response is
 * replaced with a short, fixed failure notice rather than attempting an
 * insert that would throw.
 */
export function stripUndeliveredInlineDataParts(
  parts: UIMessage['parts'],
  logger: LoggerLike,
): UIMessage['parts'] {
  let replacedPartCount = 0

  const sanitizedParts = parts.map((part): UIMessage['parts'][number] => {
    if (!hasInlineDataUrl(part)) {
      return part
    }

    replacedPartCount += 1

    return {
      type: 'text',
      text: hasImageMediaType(part)
        ? gatewayGeneratedImageFailureText
        : gatewayNonImageFileFailureText,
    }
  })

  if (replacedPartCount > 0) {
    logger.set({
      assistantFiles: {
        action: 'undelivered-inline-data-part-replaced',
        count: replacedPartCount,
      },
    })
  }

  const estimatedBytes = new TextEncoder().encode(
    JSON.stringify(sanitizedParts),
  ).byteLength

  if (estimatedBytes <= maxPersistedAssistantPartsBytes) {
    return sanitizedParts
  }

  logger.set({
    assistantFiles: {
      action: 'oversized-assistant-parts-replaced',
      estimatedBytes,
    },
    attributes: {
      assistantPersist: {
        oversizedBreakdown: buildOversizedPartTypeBreakdown(sanitizedParts),
      },
    },
  })

  return [{
    type: 'text',
    text: getPersistedOversizedResponseFailureText(),
  }]
}

function buildOversizedPartTypeBreakdown(
  parts: UIMessage['parts'],
): Record<string, number> {
  const breakdown: Record<string, number> = {}

  for (const part of parts) {
    const partBytes = new TextEncoder().encode(
      JSON.stringify(part),
    ).byteLength

    breakdown[part.type] = (breakdown[part.type] ?? 0) + partBytes
  }

  return breakdown
}

function hasInlineDataUrl(part: UIMessage['parts'][number]): boolean {
  return 'url' in part
    && typeof part.url === 'string'
    && part.url.startsWith('data:')
}

function hasImageMediaType(part: UIMessage['parts'][number]): boolean {
  return 'mediaType' in part
    && typeof part.mediaType === 'string'
    && part.mediaType.startsWith('image/')
}

function decodeBase64DataUrl(url: string): Uint8Array | null {
  const commaIndex = url.indexOf(',')

  if (!url.startsWith('data:') || commaIndex === -1) {
    return null
  }

  const meta = url.slice('data:'.length, commaIndex)

  if (!meta.endsWith(';base64')) {
    return null
  }

  const base64 = url.slice(commaIndex + 1)

  if (base64.length > maxGeneratedImageBase64Length) {
    return null
  }

  try {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)

    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index)
    }

    return bytes
  } catch {
    return null
  }
}

function buildGatewayGeneratedImageFileName(mediaType: string): string {
  const extension = getPreferredFileExtension(mediaType)

  return `generated-image-${Date.now()}.${extension}`
}

export function getGeneratedImageFileIds(
  parts: UIMessage['parts'],
  providerId?: string,
  normalizedParts?: UIMessage['parts'],
): string[] {
  const fileIds = new Set<string>()

  for (const part of parts) {
    if (
      part.type !== 'tool-generate_image'
      || part.state !== 'output-available'
      || !isImageGenerationReady(part.output, providerId)
    ) {
      continue
    }

    if (
      normalizedParts
      && !hasMatchingNormalizedFilePart(part.output, normalizedParts)
    ) {
      continue
    }

    fileIds.add(part.output.file.id)
  }

  return [...fileIds]
}

async function normalizeGeneratedImageToolParts(
  input: NormalizeAssistantMessagePartsInput,
): Promise<UIMessage['parts']> {
  const normalizedParts: UIMessage['parts'] = []
  const parts = input.parts || []
  // Some models call generate_image more than once in one turn despite the
  // tool being forced to a single choice - the redundant call fails instantly
  // with generation-busy while the real call keeps running. When the same
  // message also has a ready result, a failed part is that redundant-call
  // artifact, not a real failure worth persisting.
  const hasReadyGenerateImagePart = parts.some((candidate) => {
    return candidate.type === 'tool-generate_image'
      && candidate.state === 'output-available'
      && isImageGenerationReady(candidate.output, input.providerId)
  })

  for (const part of parts) {
    if (part.type !== 'tool-generate_image') {
      normalizedParts.push(part)
      continue
    }

    if (
      part.state === 'output-available'
      && isImageGenerationReady(part.output, input.providerId)
    ) {
      const file = await getOwnedGeneratedImageFile(
        part.output,
        input.userId,
      )

      if (!file) {
        continue
      }

      normalizedParts.push({
        type: 'file',
        mediaType: file.type,
        filename: file.name,
        url: markUrlAsGeneratedFile(`/files/${file.storageKey}`),
      })
      continue
    }

    if (part.state === 'output-error' && !hasReadyGenerateImagePart) {
      normalizedParts.push({
        type: 'text',
        text: getPersistedImageGenerationFailureText(part.errorText),
      })
    }
  }

  return normalizedParts
}

export function isKnownImageGenerationModel(
  modelId: string,
  providerId: string,
): boolean {
  const { model: modelData, provider: modelProvider } = getModel(modelId)

  return isImageGenerationModel(modelData) && modelProvider?.id === providerId
}

function isImageGenerationReady(
  output: unknown,
  providerId?: string,
): output is ImageGenerationReady {
  if (typeof output !== 'object' || output === null) {
    return false
  }

  if (!('status' in output) || output.status !== 'ready') {
    return false
  }

  if (
    !('provider' in output)
    || typeof output.provider !== 'string'
    || !(getImageGenerationProviders() as string[]).includes(output.provider)
    || (providerId !== undefined && output.provider !== providerId)
    || !('model' in output)
    || typeof output.model !== 'string'
    || !isKnownImageGenerationModel(output.model, output.provider)
    || !('file' in output)
    || typeof output.file !== 'object'
  ) {
    return false
  }

  const file = output.file

  return file !== null
    && 'id' in file
    && typeof file.id === 'string'
    && safeGeneratedImageFileIdPattern.test(file.id)
    && 'storageKey' in file
    && isSafeFileStorageKey(file.storageKey)
    && 'name' in file
    && isSafeGeneratedImageFileName(file.name)
    && 'size' in file
    && typeof file.size === 'number'
    && Number.isSafeInteger(file.size)
    && file.size > 0
    && file.size <= maxGeneratedImageBytes
    && 'type' in file
    && typeof file.type === 'string'
    && generatedImageMediaTypes.has(file.type)
    && 'source' in file
    && file.source === 'assistant'
}

async function getOwnedGeneratedImageFile(
  output: ImageGenerationReady,
  userId: number,
) {
  const file = await useDb().query.files.findFirst({
    where: {
      id: output.file.id,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      storageKey: true,
      name: true,
      size: true,
      type: true,
      source: true,
      originProvider: true,
    },
  })

  if (
    !file
    || file.storageKey !== output.file.storageKey
    || file.name !== output.file.name
    || file.size !== output.file.size
    || file.type !== output.file.type
    || file.source !== 'assistant'
    || file.originProvider !== output.provider
  ) {
    return null
  }

  return file
}

function hasMatchingNormalizedFilePart(
  output: ImageGenerationReady,
  normalizedParts: UIMessage['parts'],
): boolean {
  return normalizedParts.some((part) => {
    return part.type === 'file'
      && part.mediaType === output.file.type
      && part.filename === output.file.name
      && extractLocalFileStorageKey(part.url) === output.file.storageKey
  })
}

function isSafeGeneratedImageFileName(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= maxGeneratedImageFileNameLength
    && value.trim() === value
    && !value.includes('/')
    && !value.includes('\\')
    && !hasControlCharacters(value)
}

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const characterCode = character.charCodeAt(0)

    return characterCode <= 31 || characterCode === 127
  })
}
