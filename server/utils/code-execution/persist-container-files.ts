import type {
  CodeExecutionProvider,
  CodeExecutionSkipReason,
  CodeExecutionSkippedFile,
} from '#shared/utils/code-execution'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type {
  ContainerFileName,
  ContainerFileRef,
} from '~~/server/utils/code-execution/container-files'
import type { ContainerDocumentFormat } from '~~/server/utils/code-execution/document-validation'
import type { ProviderResourceTracker } from '~~/server/utils/code-execution/provider-cleanup'
import {
  CODE_EXECUTION_EXTRA_DOCUMENT_FILES,
  CODE_EXECUTION_MAX_FILE_BYTES,
} from '#shared/utils/code-execution'
import {
  markUrlAsEditedFile,
  markUrlAsGeneratedFile,
} from '#shared/utils/files'
import {
  downloadContainerFile,
  readContainerFileName,
} from '~~/server/utils/code-execution/container-files'
import { checkContainerDocument } from '~~/server/utils/code-execution/document-validation'
import {
  getFileExtension,
  resolveContainerFileType,
  sanitizeContainerFileName,
} from '~~/server/utils/code-execution/file-types'
import { markAiGeneratedImage } from '~~/server/utils/ai/image-provenance'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { persistFile } from '~~/server/utils/files/persist-file'
import type { SpaceId } from '~~/server/utils/spaces/filters'

function markGeneratedUrl(url: string, isEdited: boolean): string {
  const generatedUrl = markUrlAsGeneratedFile(url)

  return isEdited ? markUrlAsEditedFile(generatedUrl) : generatedUrl
}

export interface SavedContainerFile {
  fileId: string
  url: string
  filename: string
  mediaType: string
  bytes: number
}

export interface PersistContainerFilesInput {
  refs: ContainerFileRef[]
  provider: CodeExecutionProvider
  modelId: string
  userId: number
  organizationId: SpaceId
  apiKey: string
  /**
   * Files the reply may still save; zero or less once earlier steps used
   * them. PDF and Office files get `CODE_EXECUTION_EXTRA_DOCUMENT_FILES`
   * more, so a document built after many images is still kept.
   */
  remainingFileSlots: number
  /** Bytes the reply may still save; no cap when left out. */
  remainingBytes?: number
  tracker: ProviderResourceTracker
  logger: LoggerLike
  fetcher?: typeof fetch
  googleDerived?: boolean
  /**
   * Whether the run that made this file read one of the user's own images:
   * a saved image is then marked as edited with AI
   * (`compositeWithTrainedAlgorithmicMedia` and the `edited=1` URL flag
   * behind the "Edited with AI" badge), BES-577.
   */
  isEditedRef?: (ref: ContainerFileRef) => boolean
}

export interface PersistContainerFilesResult {
  saved: SavedContainerFile[]
  skipped: CodeExecutionSkippedFile[]
  provenanceMissing: number
}

const FALLBACK_SKIPPED_NAME = 'file'

function describeRef(ref: ContainerFileRef): string {
  return ref.provider !== 'anthropic' && ref.filename
    ? sanitizeContainerFileName(ref.filename)
    : FALLBACK_SKIPPED_NAME
}

interface ContainerFileCandidate {
  ref: ContainerFileRef
  name: ContainerFileName
}

const DOCUMENT_EXTENSIONS = new Set(['pdf', 'docx', 'xlsx', 'pptx'])
const DATA_EXTENSIONS = new Set(['csv', 'tsv', 'json', 'md', 'txt'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp'])

function nameOrFallback(
  ref: ContainerFileRef,
  name: ContainerFileName | null,
): string {
  return name?.filename
    ? sanitizeContainerFileName(name.filename)
    : describeRef(ref)
}

function getSaveRank(filename: string | null): number {
  const extension = filename ? getFileExtension(filename) : ''

  if (DOCUMENT_EXTENSIONS.has(extension)) {
    return 0
  }

  if (DATA_EXTENSIONS.has(extension)) {
    return 1
  }

  if (IMAGE_EXTENSIONS.has(extension)) {
    return 2
  }

  return 3
}

/**
 * Reads every file's name before any is downloaded, so the per-reply limit
 * drops the least important files, never the document the run was for:
 * PDF and Office files first, then data, then images, each group in the
 * provider's order. A name the run wrote twice keeps only its newest file.
 * A file whose name cannot be read is skipped with that reason.
 */
async function orderContainerFiles(
  input: PersistContainerFilesInput,
  skip: (filename: string, reason: CodeExecutionSkipReason) => void,
): Promise<ContainerFileCandidate[]> {
  const byName = new Map<string, ContainerFileCandidate & { order: number }>()
  const unnamed: (ContainerFileCandidate & { order: number })[] = []
  let order = 0

  for (const ref of input.refs) {
    const result = await readContainerFileName({
      ref,
      apiKey: input.apiKey,
      fetcher: input.fetcher,
    }, input.logger)

    if (!result.ok) {
      skip(describeRef(ref), result.reason)

      continue
    }

    const candidate = {
      ref,
      name: { filename: result.filename },
      order: order++,
    }

    if (!result.filename) {
      unnamed.push(candidate)

      continue
    }

    const key = sanitizeContainerFileName(result.filename).toLowerCase()
    const earlier = byName.get(key)

    if (earlier) {
      candidate.order = earlier.order
    }

    byName.set(key, candidate)
  }

  return [...byName.values(), ...unnamed]
    .sort((first, second) => {
      const rankDifference = getSaveRank(first.name.filename)
        - getSaveRank(second.name.filename)

      return rankDifference || first.order - second.order
    })
    .map(({ ref, name }) => {
      return { ref, name }
    })
}

/**
 * Downloads, checks and stores the files a provider container produced,
 * in the order `orderContainerFiles` sets, up to the reply's file and byte
 * limits. Sequential on purpose. Every file passes the type allowlist and
 * magic-byte check; images get the AI marking, PDF and Office files go
 * through the document validation seam. A file that fails any step is
 * skipped with a reason and never aborts the others. Everything is saved as
 * a private file with `originProvider` and `originModel`, so the AI badge
 * shows.
 */
export async function persistContainerFiles(
  input: PersistContainerFilesInput,
): Promise<PersistContainerFilesResult> {
  const result: PersistContainerFilesResult = {
    saved: [],
    skipped: [],
    provenanceMissing: 0,
  }

  function skip(filename: string, reason: CodeExecutionSkipReason) {
    result.skipped.push({ filename, reason })
  }

  for (const ref of input.refs) {
    if (ref.provider === 'anthropic') {
      input.tracker.trackFile(ref.fileId)
    }
  }

  const candidates = await orderContainerFiles(input, skip)
  let savedBytes = 0

  for (const { ref, name } of candidates) {
    const fileSlots = getSaveRank(name.filename) === 0
      ? input.remainingFileSlots + CODE_EXECUTION_EXTRA_DOCUMENT_FILES
      : input.remainingFileSlots

    if (result.saved.length >= fileSlots) {
      skip(nameOrFallback(ref, name), 'limit-reached')

      continue
    }

    try {
      const download = await downloadContainerFile({
        ref,
        apiKey: input.apiKey,
        fetcher: input.fetcher,
        knownName: name,
      }, input.logger)

      if (!download.ok) {
        skip(nameOrFallback(ref, name), download.reason)

        continue
      }

      const filename = sanitizeContainerFileName(
        download.filename ?? describeRef(ref),
      )

      if (
        input.remainingBytes !== undefined
        && savedBytes + download.bytes.byteLength > input.remainingBytes
      ) {
        skip(filename, 'reply-too-large')

        continue
      }

      const fileType = resolveContainerFileType(filename, download.bytes)

      if (!fileType.ok) {
        skip(filename, 'type-not-allowed')

        continue
      }

      let fileData = download.bytes
      const { type } = fileType

      if (type.kind === 'image') {
        fileData = markAiGeneratedImage({
          data: download.bytes,
          mediaType: type.mediaType as 'image/png' | 'image/jpeg' | 'image/webp',
          model: input.modelId,
          isEdit: input.isEditedRef?.(ref) === true,
          maxBytes: CODE_EXECUTION_MAX_FILE_BYTES,
        }).data
      }

      if (type.kind === 'pdf' || type.kind === 'office') {
        const check = await checkContainerDocument({
          format: type.extension as ContainerDocumentFormat,
          bytes: download.bytes,
          model: input.modelId,
        })

        if (!check.ok) {
          input.logger.set({
            attributes: {
              codeExecutionDocument: {
                format: type.extension,
                rejected: check.code,
              },
            },
          })
          skip(filename, 'validation-failed')

          continue
        }

        fileData = check.bytes

        if (check.provenance === 'missing') {
          result.provenanceMissing += 1
        }
      }

      try {
        const persisted = await persistFile({
          userId: input.userId,
          organizationId: input.organizationId,
          fileName: filename,
          mediaType: type.mediaType,
          fileData,
          source: 'assistant',
          originProvider: input.provider,
          originModel: input.modelId,
          googleDerivedAt: input.googleDerived ? new Date() : null,
          logger: input.logger,
        })

        savedBytes += download.bytes.byteLength
        result.saved.push({
          fileId: persisted.id,
          url: markGeneratedUrl(
            `/files/${persisted.storageKey}`,
            type.kind === 'image' && input.isEditedRef?.(ref) === true,
          ),
          filename,
          mediaType: type.mediaType,
          bytes: persisted.size,
        })
      } catch (exception) {
        input.logger.set({
          attributes: {
            codeExecutionPersist: { error: exceptionMessage(exception) },
          },
        })
        skip(filename, 'storage-failed')
      }
    } catch (exception) {
      input.logger.set({
        attributes: {
          codeExecutionPersist: { error: exceptionMessage(exception) },
        },
      })
      skip(nameOrFallback(ref, name), 'validation-failed')
    }
  }

  return result
}
