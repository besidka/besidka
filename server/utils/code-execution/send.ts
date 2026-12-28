import type { SpaceId } from '~~/server/utils/spaces/filters'
import type { ModelMessage } from 'ai'
import type { RequestEvent } from 'nuxt/server'
import type { ModelTool } from '#shared/types/providers.d'
import type { CodeExecutionProvider } from '#shared/utils/code-execution'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { CodeExecutionInputFile } from '~~/server/utils/code-execution/input-files'
import type { ChatInputFile } from '~~/server/utils/code-execution/chat-input-files'
import type { ProviderResourceTracker } from '~~/server/utils/code-execution/provider-cleanup'
import { forwardAnthropicContainerIdFromLastStep } from '@ai-sdk/anthropic'
import { createError } from 'evlog'
import {
  CODE_EXECUTION_MAX_INPUT_BYTES,
  CODE_EXECUTION_MAX_INPUT_FILES,
  CODE_EXECUTION_MAX_OUTPUT_FILES,
  isCodeExecutionProvider,
} from '#shared/utils/code-execution'
import { isExternalWebSearchTool } from '#shared/utils/message-metadata'
import { resolveCodeExecutionRates } from '~~/server/utils/ai/code-execution-cost'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  extractStorageKeyFromFileUrl,
  getOwnedFilesByStorageKeys,
} from '~~/server/utils/files/file-governance'
import { resolveSendFeatures } from '~~/server/utils/features/send-features'
import { sanitizeContainerFileName } from '~~/server/utils/code-execution/file-types'
import { createProviderResourceTracker } from '~~/server/utils/code-execution/provider-cleanup'
import { uploadInputFiles } from '~~/server/utils/code-execution/input-files'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { resolveKey } from '~~/server/utils/keys/resolver'

export const GEMINI_2_5_MODEL_PREFIX = 'gemini-2.5'

export const CODE_EXECUTION_INSTRUCTION = [
  'Run code is on: the AI provider runs code you write in its own sandbox,',
  'which has no internet access. Use it to analyze attached data, calculate',
  'exactly and draw charts, then explain the result in plain language.',
  'When the user asks for images or pictures and Create image is off, draw',
  'them in code and save each as its own PNG file instead of SVG, unless',
  'the user asked for SVG.',
  'Return files the user should keep (a chart or a table, for example) as',
  'png, jpg, webp, csv, tsv, txt, md, json, pdf, docx, xlsx or pptx, at most',
  `${CODE_EXECUTION_MAX_OUTPUT_FILES} files and 50 MB per reply; other types`,
  'are not saved. Put only those',
  'final files in the output folder and keep drafts, previews and',
  'intermediate files elsewhere: when there are more, PDF and Office files',
  'are saved first, then data files, then images, and the rest are lost.',
  `If you made more than ${CODE_EXECUTION_MAX_OUTPUT_FILES}, say that only`,
  `${CODE_EXECUTION_MAX_OUTPUT_FILES} will be kept.`,
  'On Anthropic copy each file into $OUTPUT_DIR (top level only); on OpenAI',
  'save it under /mnt/data; on Gemini save it in the working folder by its',
  'plain file name, never under /mnt/data or another folder, and close a',
  'figure after you save it.',
  'For a new PDF, DOCX, PPTX or XLSX with text, tables, images or formulas',
  'use create_document when it is offered; write the file in code when the',
  'user asks for what it cannot do, such as charts or editing an attached',
  'file. When the settings of the user block documents, do not make these',
  'files in code either.',
  'A document made with create_document in this chat (it has a document',
  'id) is edited only with create_document and revisionOf, so the edit is',
  'a new version of it: never rebuild it as a new file in code. Use code',
  'only to prepare what create_document cannot make, such as cropped or',
  'edited images or a chart, and put those in the next version.',
  'Do not paste a file\'s whole content into the reply when it is saved.',
  'A file reaches the user only when your reply links it by the sandbox',
  'path the provider uses (on OpenAI sandbox:/mnt/data/<name>; on Gemini',
  'write no link, the file is attached to the reply by itself). Unless',
  'save_run_code_files is offered, it is stored after the reply ends, so',
  'it cannot be saved to Google Drive or',
  'handed to another tool in the same reply: link it, and tell the user',
  'they can click Save to Google Drive on the file or ask you in their next',
  'message. Never say a file is saved or a document updated before that:',
  'say what you made and that it is being saved.',
  'Outside that link, name a file by its file name only: never write other',
  'sandbox paths, such as /tmp or a working folder, in the reply.',
].join(' ')

export const CODE_EXECUTION_SAVE_TOOL_INSTRUCTION = [
  'In this reply you can save files before it ends: after the code wrote',
  'the final files to $OUTPUT_DIR, call save_run_code_files. It returns',
  'the file_ids of the saved files, so you can look at images with',
  'view_images when it is offered and put them in a document with',
  'create_document (revisionOf',
  'for a document of this chat) in the same reply. Use only file_ids it',
  'returned, and say a document is updated only after create_document',
  'made the new version.',
].join(' ')

/**
 * The base instruction plus, when files were handed to the sandbox, the
 * names of those files and how to find them. Without it a model tends to
 * retype the data it sees in the conversation instead of reading the file.
 * With `canSaveMidReply` (the `save_run_code_files` tool is offered) it
 * also says how to use the files Run code made in the same reply.
 */
export function buildCodeExecutionInstruction(
  attachedFileNames: readonly string[] = [],
  options: { canSaveMidReply?: boolean } = {},
): string {
  const lines = [CODE_EXECUTION_INSTRUCTION]

  if (options.canSaveMidReply) {
    lines.push(CODE_EXECUTION_SAVE_TOOL_INSTRUCTION)
  }

  if (attachedFileNames.length === 0) {
    return lines.join(' ')
  }

  const names = attachedFileNames
    .slice(0, CODE_EXECUTION_MAX_INPUT_FILES)
    .map(sanitizeContainerFileName)
    .join(', ')

  return [
    ...lines,
    `These files of the chat are available inside the sandbox: ${names}.`,
    'Find them with a directory listing (OpenAI mounts them under /mnt/data,',
    'Anthropic in the container, where the name may carry a provider id)',
    'and read them in code. Do not retype or guess their content.',
  ].join(' ')
}

export interface CodeExecutionGate {
  tools: ModelTool[]
  active: boolean
  filesActive: boolean
}

export interface CodeExecutionSession {
  provider: CodeExecutionProvider
  apiKey: string
  /** Attachments of the message are uploaded to the sandbox. */
  filesActive: boolean
  /**
   * Files a run writes are downloaded and saved. Stays on in an approval
   * continuation, where `filesActive` is off so inputs are not sent twice
   * (BES-582).
   */
  outputFilesActive: boolean
  tracker: ProviderResourceTracker
  uploadedFileIds: string[]
  uploadedFileNames: string[]
  /**
   * Names of the user's images uploaded to the sandbox (BES-577): an image
   * saved by a run whose code reads one of them is marked as edited with
   * AI, not generated.
   */
  userImageNames: string[]
}

interface MessagePartLike {
  type: string
  url?: unknown
  filename?: unknown
  mediaType?: unknown
}

function isProviderRoutedDirectly(
  gatewayId: unknown,
  providerId: unknown,
): providerId is CodeExecutionProvider {
  return !gatewayId && isCodeExecutionProvider(providerId)
}

/**
 * Decides whether "Run code" is on for this send. A request that asks for it
 * on a gateway model or on a provider that has no sandbox is refused: the
 * tool exists only on the direct Anthropic, OpenAI and Google routes. A
 * request that asks for it while the feature is off for the user (flag, role
 * or the Labs opt-in, or the organization) is not an error: the tool is
 * dropped before anything is registered, so nothing is spent and a retry of an
 * older message works.
 */
export async function resolveCodeExecutionGate(input: {
  event: Pick<RequestEvent, 'context'>
  /** The space of the chat. */
  organizationId: SpaceId
  requestedTools: ModelTool[]
  gatewayId: unknown
  providerId: unknown
  modelId?: string
  logger: LoggerLike
}): Promise<CodeExecutionGate> {
  if (!input.requestedTools.includes('code_execution')) {
    return { tools: input.requestedTools, active: false, filesActive: false }
  }

  if (!isProviderRoutedDirectly(input.gatewayId, input.providerId)) {
    throw createError({
      message: 'The selected model does not support the requested tool.',
      status: 400,
      why: 'Run code is only available on direct Anthropic, OpenAI and Google models.',
      fix: 'Choose one of those models or turn off Run code.',
    })
  }

  if (
    input.providerId === 'google'
    && input.modelId?.startsWith(GEMINI_2_5_MODEL_PREFIX)
    && input.requestedTools.some(isExternalWebSearchTool)
  ) {
    throw createError({
      message: 'The selected model does not support the requested tool.',
      status: 400,
      why: 'Run code on Gemini 2.5 cannot be combined with Brave or Exa search.',
      fix: 'Turn off one of them, or choose a Gemini 3 or later model.',
    })
  }

  const features = await resolveSendFeatures(
    input.event,
    ['code-execution', 'code-execution.files'],
    input.organizationId,
    input.logger,
  )
  const active = features.isFeatureActive('code-execution')
  const withoutCodeExecution = input.requestedTools.filter((tool) => {
    return tool !== 'code_execution'
  })

  input.logger.set({
    attributes: { codeExecutionGate: { active } },
  })

  return {
    tools: active ? input.requestedTools : withoutCodeExecution,
    active,
    filesActive: active && features.isFeatureActive('code-execution.files'),
  }
}

/**
 * Splits the files gate of one send into inputs and outputs. An approval
 * continuation that is not a Run code resume does not upload the message's
 * attachments again (they reached the sandbox in the paused send), but the
 * files its runs write, such as the output of a skill script approved on
 * the card, are still saved (BES-582).
 */
export function resolveContinuationFilesGate<
  Gate extends CodeExecutionGate,
>(gate: Gate, input: {
  isResume: boolean
  isRunCodeResume: boolean
}): Gate & { outputFilesActive: boolean } {
  const outputFilesActive = gate.active && gate.filesActive

  if (input.isResume && !input.isRunCodeResume) {
    return { ...gate, filesActive: false, outputFilesActive }
  }

  return { ...gate, outputFilesActive }
}

interface DescribedInputFile {
  storageKey: string
  name: string
  mediaType: string
  size: number
}

function describeCurrentMessageFiles(
  parts: MessagePartLike[],
): Map<string, { name: string, mediaType: string }> {
  const described = new Map<string, { name: string, mediaType: string }>()

  for (const part of parts) {
    if (part.type !== 'file' || typeof part.url !== 'string') {
      continue
    }

    const key = extractStorageKeyFromFileUrl(part.url)

    if (key) {
      described.set(key, {
        name: typeof part.filename === 'string' ? part.filename : 'file',
        mediaType: typeof part.mediaType === 'string'
          ? part.mediaType
          : 'application/octet-stream',
      })
    }
  }

  return described
}

async function selectCurrentMessageFiles(
  parts: MessagePartLike[],
  userId: number,
): Promise<DescribedInputFile[]> {
  const described = describeCurrentMessageFiles(parts)
  const storageKeys = [...described.keys()]

  if (storageKeys.length === 0) {
    return []
  }

  const owned = await getOwnedFilesByStorageKeys(
    userId,
    storageKeys,
    { withProjectFiles: true },
  )
  const selected: DescribedInputFile[] = []

  for (const storageKey of storageKeys) {
    const record = described.get(storageKey)
    const ownedFile = owned.get(storageKey)

    if (record && ownedFile) {
      selected.push({ storageKey, ...record, size: ownedFile.size })
    }
  }

  return selected
}

/**
 * The attachments of the current message first, then the earlier files of
 * the chat a model named in `request_run_code` (BES-560), within the caps
 * both share: `CODE_EXECUTION_MAX_INPUT_FILES` files and
 * `CODE_EXECUTION_MAX_INPUT_BYTES` in all. A file that is both is taken once.
 */
export function selectCodeExecutionInputs(
  current: readonly DescribedInputFile[],
  earlier: readonly ChatInputFile[],
): DescribedInputFile[] {
  const selected: DescribedInputFile[] = []
  const storageKeys = new Set<string>()
  let selectedBytes = 0

  const candidates: DescribedInputFile[] = [
    ...current,
    ...earlier.map((file) => {
      return {
        storageKey: file.storageKey,
        name: file.name,
        mediaType: file.mediaType,
        size: file.size,
      }
    }),
  ]

  for (const candidate of candidates) {
    if (storageKeys.has(candidate.storageKey)) {
      continue
    }

    if (
      selected.length >= CODE_EXECUTION_MAX_INPUT_FILES
      || selectedBytes + candidate.size > CODE_EXECUTION_MAX_INPUT_BYTES
    ) {
      continue
    }

    storageKeys.add(candidate.storageKey)
    selectedBytes += candidate.size
    selected.push(candidate)
  }

  return selected
}

/**
 * Whether files from earlier in the chat can reach the sandbox once Run code
 * turns on (BES-560): only direct Anthropic and OpenAI upload input files,
 * and only while Run code files are on. Gemini takes input inline and gets
 * none of them.
 */
export function canRunCodeTakeEarlierFiles(input: {
  gatewayId: unknown
  providerId: unknown
  isFilesFeatureActive: boolean
}): boolean {
  return input.isFilesFeatureActive
    && isProviderRoutedDirectly(input.gatewayId, input.providerId)
    && (input.providerId === 'anthropic' || input.providerId === 'openai')
}

/**
 * Splits earlier chat files into the ones that fit the sandbox caps after
 * the current message's attachments (10 files, 20 MB, the current files
 * first) and the ones left out, so the request result and the approval
 * card name only what really reaches the sandbox.
 */
export async function fitEarlierRunCodeFiles(input: {
  userId: number
  newMessageParts: MessagePartLike[]
  earlier: readonly ChatInputFile[]
}): Promise<{ fitting: ChatInputFile[], leftOut: ChatInputFile[] }> {
  if (input.earlier.length === 0) {
    return { fitting: [], leftOut: [] }
  }

  const current = await selectCurrentMessageFiles(
    input.newMessageParts,
    input.userId,
  )
  const selectedKeys = new Set(
    selectCodeExecutionInputs(current, input.earlier).map((file) => {
      return file.storageKey
    }),
  )
  const fitting: ChatInputFile[] = []
  const leftOut: ChatInputFile[] = []

  for (const file of input.earlier) {
    if (selectedKeys.has(file.storageKey)) {
      fitting.push(file)
    } else {
      leftOut.push(file)
    }
  }

  return { fitting, leftOut }
}

async function readInputFiles(
  selected: readonly DescribedInputFile[],
  logger: LoggerLike,
): Promise<CodeExecutionInputFile[]> {
  const storage = useFileStorage()
  const files: CodeExecutionInputFile[] = []

  for (const file of selected) {
    try {
      const object = await storage.get(file.storageKey)

      if (!object) {
        continue
      }

      files.push({
        name: file.name,
        mediaType: file.mediaType,
        bytes: new Uint8Array(await object.arrayBuffer()),
      })
    } catch (exception) {
      logger.set({
        attributes: {
          codeExecutionInputs: { error: exceptionMessage(exception) },
        },
      })
    }
  }

  return files
}

/**
 * Opens the provider side of one "Run code" send: decrypts the user's key
 * (never logged), creates the tracker that deletes everything Besidka puts at
 * the provider, and, with `code-execution.files`, uploads the attachments of
 * the current message for Anthropic and OpenAI, plus the earlier files of
 * the chat a model asked for (`earlierFiles`, already scoped to the chat).
 * Gemini takes attachments inline.
 */
export async function startCodeExecutionSession(input: {
  scope: KeyScope
  provider: CodeExecutionProvider
  filesActive: boolean
  outputFilesActive?: boolean
  newMessageParts: MessagePartLike[]
  earlierFiles?: readonly ChatInputFile[]
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<CodeExecutionSession> {
  const key = await resolveKey({
    scope: input.scope,
    provider: input.provider,
  })

  if (!key) {
    throw createError({
      message: 'An API key is required for this provider.',
      status: 401,
    })
  }

  const apiKey = await key.decrypt()
  const tracker = createProviderResourceTracker({
    provider: input.provider,
    apiKey,
    logger: input.logger,
    fetcher: input.fetcher,
  })
  const session: CodeExecutionSession = {
    provider: input.provider,
    apiKey,
    filesActive: input.filesActive,
    outputFilesActive: input.outputFilesActive ?? input.filesActive,
    tracker,
    uploadedFileIds: [],
    uploadedFileNames: [],
    userImageNames: [],
  }

  if (input.provider === 'google') {
    return session
  }

  if (!input.filesActive) {
    if (session.outputFilesActive) {
      session.userImageNames = await readUserImageNamesWithoutUpload(
        input.newMessageParts,
        input.scope.userId,
        input.earlierFiles ?? [],
        input.logger,
      )
    }

    return session
  }

  try {
    const current = await selectCurrentMessageFiles(
      input.newMessageParts,
      input.scope.userId,
    )
    const files = await readInputFiles(
      selectCodeExecutionInputs(current, input.earlierFiles ?? []),
      input.logger,
    )
    const uploaded = await uploadInputFiles({
      provider: input.provider,
      apiKey,
      files,
      tracker,
      logger: input.logger,
      fetcher: input.fetcher,
    })

    session.uploadedFileIds = uploaded.map(file => file.fileId)
    session.uploadedFileNames = uploaded.map(file => file.name)
    session.userImageNames = uploaded
      .filter((file) => {
        return file.mediaType.startsWith('image/')
      })
      .map(file => file.name)
  } catch (exception) {
    await tracker.cleanup()
    throw exception
  }

  return session
}

/**
 * The names of the user's images that an approval continuation's sandbox
 * holds from the paused send, read without uploading them again, so a run
 * that edits one is still marked as edited with AI (BES-577, BES-582).
 */
async function readUserImageNamesWithoutUpload(
  parts: MessagePartLike[],
  userId: number,
  earlierFiles: readonly ChatInputFile[],
  logger: LoggerLike,
): Promise<string[]> {
  try {
    const current = await selectCurrentMessageFiles(parts, userId)

    return selectCodeExecutionInputs(current, earlierFiles)
      .filter((file) => {
        return file.mediaType.startsWith('image/')
      })
      .map(file => file.name)
  } catch (exception) {
    logger.set({
      attributes: {
        codeExecutionImageNames: { error: exceptionMessage(exception) },
      },
    })

    return []
  }
}

export function resolveCodeExecutionRatesFromConfig() {
  return resolveCodeExecutionRates(useRuntimeConfig().public)
}

/**
 * Adds the uploaded files to the last user message as Anthropic
 * `container_upload` blocks, which hand them to the code execution
 * container instead of the model's context.
 */
export function appendAnthropicContainerUploads(
  messages: ModelMessage[],
  fileIds: string[],
): ModelMessage[] {
  if (fileIds.length === 0) {
    return messages
  }

  const lastUserIndex = messages.findLastIndex((message) => {
    return message.role === 'user'
  })

  if (lastUserIndex === -1) {
    return messages
  }

  const lastUser = messages[lastUserIndex]

  if (!lastUser || lastUser.role !== 'user') {
    return messages
  }

  const content = typeof lastUser.content === 'string'
    ? [{ type: 'text' as const, text: lastUser.content }]
    : lastUser.content
  const uploads = fileIds.map((fileId) => {
    return {
      type: 'file' as const,
      data: { anthropic: fileId },
      mediaType: 'application/octet-stream',
      providerOptions: { anthropic: { containerUpload: true } },
    }
  })

  return messages.map((message, index) => {
    return index === lastUserIndex
      ? { ...lastUser, content: [...content, ...uploads] }
      : message
  })
}

type PrepareStep = (options: { steps: unknown[] }) => unknown

/**
 * Keeps the Anthropic container across the steps of a tool loop, so files
 * and state from an earlier step are still there. Only wraps a loop that
 * already exists; without app tools there is a single step.
 */
export function withAnthropicContainerForwarding<
  TOptions extends { prepareStep: unknown },
>(options: TOptions): TOptions {
  const original = options.prepareStep as PrepareStep

  const prepareStep = async (stepOptions: { steps: unknown[] }) => {
    const base = await original(stepOptions) as
      | { providerOptions?: Record<string, Record<string, unknown>> }
      | undefined
    const forwarded = forwardAnthropicContainerIdFromLastStep({
      steps: stepOptions.steps as Parameters<
        typeof forwardAnthropicContainerIdFromLastStep
      >[0]['steps'],
    })

    if (!forwarded?.providerOptions) {
      return base
    }

    return {
      ...base,
      providerOptions: {
        ...base?.providerOptions,
        ...forwarded.providerOptions,
        anthropic: {
          ...base?.providerOptions?.anthropic,
          ...forwarded.providerOptions.anthropic,
        },
      },
    }
  }

  return { ...options, prepareStep }
}
