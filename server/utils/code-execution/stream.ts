import type { UIMessageChunk } from 'ai'
import type {
  CodeExecutionProvider,
  CodeExecutionSkippedFile,
} from '#shared/utils/code-execution'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { CodeExecutionRates } from '~~/server/utils/ai/code-execution-cost'
import type { ContainerFileRef } from '~~/server/utils/code-execution/container-files'
import type { ProviderResourceTracker } from '~~/server/utils/code-execution/provider-cleanup'
import {
  CODE_EXECUTION_FILES_PART_TYPE,
  CODE_EXECUTION_SAVING_PART_TYPE,
  CODE_EXECUTION_MAX_OUTPUT_BYTES,
  CODE_EXECUTION_MAX_OUTPUT_FILES,
  CODE_EXECUTION_TOOL_NAME,
  SAVE_RUN_CODE_FILES_TOOL_NAME,
} from '#shared/utils/code-execution'
import type {
  RunCodeSaveBridge,
  RunCodeSaveResult,
} from '~~/server/utils/code-execution/save-files-tool'
import {
  describeCodeExecutionUsage,
  getCodeExecutionCost,
} from '~~/server/utils/ai/code-execution-cost'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  capErrorText,
  compactCodeExecutionInput,
  compactCodeExecutionOutput,
} from '~~/server/utils/code-execution/compact'
import {
  collectAnthropicContainerFileRefs,
  getContainerFileKey,
  isContainerFileCitationChunk,
  readOpenAiContainerFileCitation,
  stripContainerFileReferences,
} from '~~/server/utils/code-execution/container-files'
import type { InlineRunFile } from '~~/server/utils/code-execution/inline-files'
import {
  codeReadsInlineInputImage,
  createInlineFileNamer,
  getInlineFileExtension,
  readInlineFileChunk,
  resolveInlineRunFiles,
} from '~~/server/utils/code-execution/inline-files'
import { persistContainerFiles } from '~~/server/utils/code-execution/persist-container-files'
import { sanitizeContainerFileName } from '~~/server/utils/code-execution/file-types'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { SpaceId } from '~~/server/utils/spaces/filters'

export const BESIDKA_FILE_METADATA_KEY = 'besidka'

const CONTAINER_ID_IN_DELTA = /"containerId":"([A-Za-z0-9_-]{1,200})"/

export interface CreateCodeExecutionStreamInput {
  provider: CodeExecutionProvider
  modelId: string
  userId: number
  organizationId: SpaceId
  /** The scope of the key that pays for the runs. */
  keyScope?: KeyScope
  apiKey: string
  filesEnabled: boolean
  skillsAttached?: number
  tracker: ProviderResourceTracker
  rates: CodeExecutionRates
  logger: LoggerLike
  persistFiles?: typeof persistContainerFiles
  fetcher?: typeof fetch
  isGoogleDerived?: () => boolean
  saveBridge?: RunCodeSaveBridge
  /**
   * The user's images in the sandbox (BES-577): an image a run saves is
   * marked as edited with AI when that run's code names one of them.
   */
  userImageNames?: readonly string[]
}

/**
 * The files saved and skipped when a step or the reply ended: the model
 * wrote its text before they were saved, so it never learned which ones
 * made it (BES-574).
 */
export interface CodeExecutionEndOfStepFiles {
  saved: string[]
  skipped: CodeExecutionSkippedFile[]
}

export interface CodeExecutionStream {
  apply: (
    stream: ReadableStream<UIMessageChunk>,
  ) => ReadableStream<UIMessageChunk>
  getSavedFileIds: () => string[]
  getEndOfStepFiles: () => CodeExecutionEndOfStepFiles
}

/**
 * The lower-case file names, with extension, the code of a run would use to
 * open the user's images (BES-577).
 */
export function buildUserImageNames(names: readonly string[]): string[] {
  const result = new Set<string>()

  for (const name of names) {
    const sanitized = sanitizeContainerFileName(name).toLowerCase()

    if (/\.[a-z0-9]{1,5}$/.test(sanitized)) {
      result.add(sanitized)
    }
  }

  return [...result]
}

function collectInputText(value: unknown, texts: string[], depth = 0) {
  if (depth > 4) {
    return
  }

  if (typeof value === 'string') {
    texts.push(value.toLowerCase())

    return
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectInputText(item, texts, depth + 1)
    }

    return
  }

  const record = readRecord(value)

  if (!record) {
    return
  }

  for (const item of Object.values(record)) {
    collectInputText(item, texts, depth + 1)
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Whether the code of one run names one of the user's images: the whole
 * file name with its extension, standing alone (in quotes, after a path
 * slash or a space). A run that opens them without naming them (a glob, a
 * directory listing) or names something that only looks alike is not
 * matched, so its images keep the plain AI-generated mark.
 */
export function codeNamesUserImage(
  rawInput: unknown,
  names: readonly string[],
): boolean {
  if (names.length === 0) {
    return false
  }

  const texts: string[] = []

  collectInputText(rawInput, texts)

  return names.some((name) => {
    const pattern = new RegExp(
      `(?:^|[\\s'"\`/\\\\(=,])${escapeRegExp(name)}(?=$|[\\s'"\`)\\],;:])`,
    )

    return texts.some(text => pattern.test(text))
  })
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/**
 * Sits between the AI SDK UI stream and its two consumers (the client and the
 * persistence reader), so both see the same, already safe chunks:
 *
 * - the code and output of each run are reduced to the compact form (32 KB
 *   caps, no encrypted payload, no provider file ids or container ids);
 * - the files a run produced are collected (Anthropic result ids, OpenAI
 *   citation chunks, Gemini's unnamed inline files), downloaded with the
 *   user's key at the end of each step, checked and stored, and announced as
 *   ordinary `file` chunks plus one `data-code-execution-files` chunk for the
 *   ones that were skipped;
 * - at the end of the send everything Besidka created at the provider is
 *   deleted, on success and failure, and the usage is logged.
 */
export function createCodeExecutionStream(
  input: CreateCodeExecutionStreamInput,
): CodeExecutionStream {
  const persistFiles = input.persistFiles ?? persistContainerFiles
  const codeToolCallIds = new Set<string>()
  const pendingRefs = new Map<string, ContainerFileRef>()
  const seenRefs = new Set<string>()
  const containerIds = new Set<string>()
  const savedFileIds: string[] = []
  const endOfStepFiles: CodeExecutionEndOfStepFiles = {
    saved: [],
    skipped: [],
  }
  const usage = {
    calls: 0,
    files: 0,
    bytes: 0,
    skipped: 0,
    provenanceMissing: 0,
  }
  const editedRefKeys = new Set<string>()
  const userImageNames = buildUserImageNames(input.userImageNames ?? [])
  const codeReadsUserImage = new Map<string, boolean>()
  let stepReadsUserImage = false
  const inlineFileNamer = createInlineFileNamer()
  let inlineRun: { id: string, code: string, files: InlineRunFile[] } | null
    = null
  let isFinished = false
  let savingSteps = 0

  function addRef(ref: ContainerFileRef, readsUserImage: boolean) {
    const key = getContainerFileKey(ref)

    if (seenRefs.has(key)) {
      return
    }

    seenRefs.add(key)
    pendingRefs.set(key, ref)

    if (readsUserImage) {
      editedRefKeys.add(key)
    }

    if (ref.provider === 'openai') {
      containerIds.add(ref.containerId)
      input.tracker.trackContainer(ref.containerId)
    } else if (ref.provider === 'anthropic') {
      input.tracker.trackFile(ref.fileId)
    }
  }

  function startInlineRun(id: string, rawInput: unknown) {
    const code = readRecord(rawInput)?.code

    collectInlineRunFiles()
    inlineRun = {
      id,
      code: typeof code === 'string' ? code : '',
      files: [],
    }
  }

  /**
   * Gemini sends the files of a run after its result, so they are complete
   * only when the next run starts or the step ends.
   */
  function collectInlineRunFiles() {
    if (!inlineRun || inlineRun.files.length === 0) {
      return
    }

    const { id, code, files } = inlineRun
    const readsUserImage = codeReadsInlineInputImage(code)

    inlineRun.files = []

    const unknownMediaTypes = files
      .map(file => file.mediaType.slice(0, 100))
      .filter(mediaType => !getInlineFileExtension(mediaType))

    if (unknownMediaTypes.length > 0) {
      input.logger.set({
        attributes: {
          codeExecutionInline: {
            unknownMediaTypes: [...new Set(unknownMediaTypes)],
          },
        },
      })
    }

    for (const ref of resolveInlineRunFiles({
      files,
      code,
      runId: `${id}:${seenRefs.size}`,
      namer: inlineFileNamer,
    })) {
      addRef(ref, readsUserImage)
    }
  }

  function holdInlineFile(chunk: UIMessageChunk): boolean {
    if (!inlineRun || !input.filesEnabled) {
      return false
    }

    const file = readInlineFileChunk(chunk)

    if (!file) {
      return false
    }

    inlineRun.files.push(file)

    return true
  }

  async function persistFilesSafely(
    refs: ContainerFileRef[],
  ): Promise<Awaited<ReturnType<typeof persistContainerFiles>>> {
    try {
      return await persistFiles({
        refs,
        provider: input.provider,
        modelId: input.modelId,
        userId: input.userId,
        organizationId: input.organizationId,
        apiKey: input.apiKey,
        remainingFileSlots: CODE_EXECUTION_MAX_OUTPUT_FILES - usage.files,
        remainingBytes: Math.max(
          0,
          CODE_EXECUTION_MAX_OUTPUT_BYTES - usage.bytes,
        ),
        tracker: input.tracker,
        logger: input.logger,
        fetcher: input.fetcher,
        googleDerived: input.isGoogleDerived?.() === true,
        isEditedRef: (ref) => {
          return editedRefKeys.has(getContainerFileKey(ref))
        },
      })
    } catch (exception) {
      input.logger.set({
        attributes: {
          codeExecutionPersist: { error: exceptionMessage(exception) },
        },
      })

      return {
        saved: [],
        skipped: refs.map((ref) => {
          return {
            filename: ref.provider !== 'anthropic' && ref.filename
              ? sanitizeContainerFileName(ref.filename)
              : 'file',
            reason: 'download-failed' as const,
          }
        }),
        provenanceMissing: 0,
      }
    }
  }

  async function flushPendingFiles(
    controller: TransformStreamDefaultController<UIMessageChunk>,
  ): Promise<RunCodeSaveResult> {
    collectInlineRunFiles()

    const refs = [...pendingRefs.values()]

    pendingRefs.clear()
    stepReadsUserImage = false

    if (refs.length === 0 || !input.filesEnabled) {
      return { saved: [], skipped: [] }
    }

    savingSteps += 1

    const savingPartId = `code-execution-saving-${savingSteps}`

    controller.enqueue({
      type: CODE_EXECUTION_SAVING_PART_TYPE,
      id: savingPartId,
      data: { count: refs.length },
    } as UIMessageChunk)

    const result = await persistFilesSafely(refs)

    for (const file of result.saved) {
      savedFileIds.push(file.fileId)
      usage.files += 1
      usage.bytes += file.bytes
      controller.enqueue({
        type: 'file',
        url: file.url,
        mediaType: file.mediaType,
        providerMetadata: {
          [BESIDKA_FILE_METADATA_KEY]: { filename: file.filename },
        },
      })
    }

    controller.enqueue({
      type: CODE_EXECUTION_SAVING_PART_TYPE,
      id: savingPartId,
      data: { count: 0 },
    } as UIMessageChunk)

    usage.skipped += result.skipped.length
    usage.provenanceMissing += result.provenanceMissing

    if (result.skipped.length > 0) {
      controller.enqueue({
        type: CODE_EXECUTION_FILES_PART_TYPE,
        data: {
          savedCount: result.saved.length,
          skipped: result.skipped,
        },
      } as UIMessageChunk)
    }

    return {
      saved: result.saved.map((file) => {
        return {
          fileId: file.fileId,
          filename: file.filename,
          mediaType: file.mediaType,
        }
      }),
      skipped: result.skipped,
    }
  }

  async function saveForTool(
    toolCallId: string,
    controller: TransformStreamDefaultController<UIMessageChunk>,
  ) {
    if (!input.saveBridge) {
      return
    }

    try {
      input.saveBridge.resolveSave(
        toolCallId,
        await flushPendingFiles(controller),
      )
    } catch (exception) {
      input.logger.set({
        attributes: {
          codeExecutionSaveTool: { error: exceptionMessage(exception) },
        },
      })
      input.saveBridge.resolveSave(toolCallId, null)
    }
  }

  function discardPendingRefs() {
    pendingRefs.clear()
    inlineRun = null
  }

  async function finishSend() {
    if (isFinished) {
      return
    }

    isFinished = true

    const sendUsage = {
      provider: input.provider,
      calls: usage.calls,
      containers: containerIds.size,
      files: usage.files,
      bytes: usage.bytes,
      skipped: usage.skipped,
      skills: input.skillsAttached,
    }

    input.logger.set({
      attributes: {
        codeExecution: {
          ...describeCodeExecutionUsage(sendUsage, input.rates),
          provenanceMissing: usage.provenanceMissing,
        },
      },
    })

    if (input.keyScope && usage.calls > 0) {
      await recordKeyUsage({
        scope: input.keyScope,
        provider: input.provider,
        feature: 'run-code',
        model: input.modelId,
        requests: usage.calls,
        cost: getCodeExecutionCost(sendUsage, input.rates),
      })
    }
  }

  function handleToolChunk(
    chunk: UIMessageChunk,
  ): UIMessageChunk | null | undefined {
    if (chunk.type === 'tool-input-start') {
      if (chunk.toolName === CODE_EXECUTION_TOOL_NAME) {
        codeToolCallIds.add(chunk.toolCallId)
      }

      return undefined
    }

    if (chunk.type === 'tool-input-available') {
      if (chunk.toolName !== CODE_EXECUTION_TOOL_NAME) {
        return undefined
      }

      codeToolCallIds.add(chunk.toolCallId)

      if (input.provider === 'google') {
        startInlineRun(chunk.toolCallId, chunk.input)
      }

      const readsUserImage = codeNamesUserImage(
        chunk.input,
        userImageNames,
      )

      codeReadsUserImage.set(chunk.toolCallId, readsUserImage)
      stepReadsUserImage ||= readsUserImage

      const containerId = readRecord(chunk.input)?.containerId

      if (typeof containerId === 'string') {
        containerIds.add(containerId)
        input.tracker.trackContainer(containerId)
      }

      return { ...chunk, input: compactCodeExecutionInput(chunk.input) }
    }

    if (
      chunk.type === 'tool-output-available'
      && codeToolCallIds.has(chunk.toolCallId)
    ) {
      usage.calls += 1

      if (input.provider === 'anthropic') {
        const readsUserImage
          = codeReadsUserImage.get(chunk.toolCallId) === true

        for (const ref of collectAnthropicContainerFileRefs(chunk.output)) {
          addRef(ref, readsUserImage)
        }
      }

      const compacted = compactCodeExecutionOutput(chunk.output)

      if (compacted.errorText) {
        return {
          type: 'tool-output-error',
          toolCallId: chunk.toolCallId,
          errorText: compacted.errorText,
          providerExecuted: chunk.providerExecuted,
        }
      }

      return { ...chunk, output: compacted.output }
    }

    if (
      chunk.type === 'tool-output-error'
      && codeToolCallIds.has(chunk.toolCallId)
    ) {
      usage.calls += 1

      return { ...chunk, errorText: capErrorText(chunk.errorText) }
    }

    return undefined
  }

  function trackContainerFromInputDelta(delta: string) {
    const match = CONTAINER_ID_IN_DELTA.exec(delta)

    if (match?.[1]) {
      containerIds.add(match[1])
      input.tracker.trackContainer(match[1])
    }
  }

  const transform = new TransformStream<UIMessageChunk, UIMessageChunk>({
    async transform(chunk, controller) {
      if (
        chunk.type === 'source-document'
        && isContainerFileCitationChunk(chunk)
      ) {
        const ref = readOpenAiContainerFileCitation(chunk)

        if (ref) {
          addRef(ref, stepReadsUserImage)
        }

        return
      }

      if (holdInlineFile(chunk)) {
        return
      }

      if (
        chunk.type === 'tool-input-delta'
        && codeToolCallIds.has(chunk.toolCallId)
      ) {
        trackContainerFromInputDelta(chunk.inputTextDelta)

        return
      }

      if (
        chunk.type === 'text-start'
        || chunk.type === 'text-delta'
        || chunk.type === 'text-end'
      ) {
        controller.enqueue(stripContainerFileReferences(chunk))

        return
      }

      if (
        chunk.type === 'tool-input-available'
        && chunk.toolName === SAVE_RUN_CODE_FILES_TOOL_NAME
      ) {
        controller.enqueue(chunk)
        await saveForTool(chunk.toolCallId, controller)

        return
      }

      const replacement = handleToolChunk(chunk)

      if (chunk.type === 'finish-step' || chunk.type === 'finish') {
        const result = await flushPendingFiles(controller)

        if (result) {
          endOfStepFiles.saved.push(...result.saved.map((file) => {
            return file.filename
          }))
          endOfStepFiles.skipped.push(...result.skipped)
        }

        if (chunk.type === 'finish') {
          await finishSend()
        }
      }

      if (chunk.type === 'abort' || chunk.type === 'error') {
        discardPendingRefs()
        input.saveBridge?.settleAll()
      }

      if (chunk.type === 'finish') {
        input.saveBridge?.settleAll()
      }

      controller.enqueue(replacement ?? chunk)
    },
    async flush() {
      discardPendingRefs()
      input.saveBridge?.settleAll()
      await finishSend()
      input.tracker.cleanup()
    },
  })

  return {
    apply(stream) {
      return stream.pipeThrough(transform)
    },
    getSavedFileIds() {
      return [...savedFileIds]
    },
    getEndOfStepFiles() {
      return {
        saved: [...endOfStepFiles.saved],
        skipped: [...endOfStepFiles.skipped],
      }
    },
  }
}
