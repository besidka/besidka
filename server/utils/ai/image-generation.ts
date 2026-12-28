import type { ImageModel, UIMessage } from 'ai'
import type { OpenAIImageModelGenerationOptions } from '@ai-sdk/openai'
import type { GoogleLanguageModelOptions } from '@ai-sdk/google'
import type {
  ImageGenerationAspectRatio,
  ImageGenerationProvider,
  ImageGenerationToolOutput,
} from '#shared/types/image-generation.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { ImageGenerationLease } from './image-generation-lock'
import { createError } from 'evlog'
import { generateImage, tool } from 'ai'
import { z } from 'zod'
import {
  extractLocalFileStorageKey,
  getPreferredFileExtension,
  isGeneratedFilePart,
  normalizeMediaType,
} from '#shared/utils/files'
import {
  getEffectiveUserFilePolicy,
  getUserStorageUsageBytes,
} from '~~/server/utils/files/file-governance'
import { persistFile } from '~~/server/utils/files/persist-file'
import {
  SOURCE_IMAGE_UNAVAILABLE_MESSAGE,
  getSafeImageGenerationError,
} from '~~/server/utils/ai/image-generation-errors'
import { getImageGenerationCost } from '~~/server/utils/ai/image-generation-cost'
import { markAiGeneratedImage } from '~~/server/utils/ai/image-provenance'
import {
  acquireImageGenerationLease,
  releaseImageGenerationLease,
} from './image-generation-lock'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'

export const MAX_GENERATED_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_GENERATED_IMAGE_DIMENSION = 8192
export const MAX_GENERATED_IMAGE_PIXELS = 64 * 1024 * 1024
export const MAX_IMAGE_EDIT_SOURCE_IMAGES = 16
export const MAX_IMAGE_EDIT_SOURCE_BYTES = 20 * 1024 * 1024
export const IMAGE_EDIT_SUPPORTED_MEDIA_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
])

type GenerateImageOptions = Parameters<typeof generateImage>[0]

const imageAspectRatios = [
  '1:1',
  '2:3',
  '3:2',
] as const satisfies readonly ImageGenerationAspectRatio[]

const generateImageInputSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  aspectRatio: z.enum(imageAspectRatios).default('1:1'),
  fileName: z.string().trim().min(1).max(120).optional(),
})

const editPreviousImageInputSchema = generateImageInputSchema.extend({
  editPreviousImage: z.boolean().optional(),
})

type ImageGenerationInput = z.infer<typeof editPreviousImageInputSchema>

type ImageGenerationToolMode
  = 'generate' | 'edit-attached' | 'edit-previous-available'

type ImageEditSource = 'attached' | 'previous' | 'none'

const MAX_PREVIOUS_IMAGE_NAME_LENGTH = 120

export interface PreviousGeneratedImage {
  storageKey: string
  filename?: string
  mediaType: string
}

export interface PreviousImageSource {
  name?: string
  load: () => Promise<string | null>
}

export interface CreateImageGenerationToolInput {
  userId: number
  /** The scope of the key that pays for the image. */
  keyScope?: KeyScope
  organizationId: SpaceId
  provider: ImageGenerationProvider
  model: string
  imageModel: ImageModel
  logger: LoggerLike
  requestId?: string
  sourceImages?: string[]
  previousImage?: PreviousImageSource
  onGenerated?: (result: {
    aspectRatio: ImageGenerationAspectRatio
  }) => void
  isGoogleDerived?: () => boolean
}

function getDataUrlMediaType(url: string): string {
  const header = url.slice('data:'.length).split(/[;,]/, 1)[0] || ''

  return normalizeMediaType(header)
}

function estimateDataUrlBytes(url: string): number {
  const base64Length = url.length - (url.indexOf(',') + 1)

  return Math.ceil(base64Length * 3 / 4)
}

/**
 * Keeps the data-URL images that OpenAI's image edit endpoint accepts, in
 * their original order, capped by the endpoint's image count and by a
 * raw-byte budget. The media type is read from the data URL header, which is
 * what the AI SDK sends to OpenAI. Images that do not fit the remaining
 * budget are skipped.
 */
export function filterImageEditSourceImages(urls: string[]): string[] {
  const sourceImages: string[] = []
  let totalBytes = 0

  for (const url of urls) {
    if (sourceImages.length >= MAX_IMAGE_EDIT_SOURCE_IMAGES) {
      break
    }

    if (
      !url.startsWith('data:')
      || !IMAGE_EDIT_SUPPORTED_MEDIA_TYPES.has(getDataUrlMediaType(url))
    ) {
      continue
    }

    const imageBytes = estimateDataUrlBytes(url)

    if (totalBytes + imageBytes > MAX_IMAGE_EDIT_SOURCE_BYTES) {
      continue
    }

    totalBytes += imageBytes
    sourceImages.push(url)
  }

  return sourceImages
}

/**
 * Returns the edit-capable data-URL image parts of the latest user message.
 * Earlier turns are deliberately ignored.
 */
export function getImageEditSourceImages(messages: UIMessage[]): string[] {
  const latestUserMessage = messages.findLast((message) => {
    return message.role === 'user'
  })

  if (!latestUserMessage || !Array.isArray(latestUserMessage.parts)) {
    return []
  }

  const urls: string[] = []

  for (const part of latestUserMessage.parts) {
    if (part.type === 'file' && typeof part.url === 'string') {
      urls.push(part.url)
    }
  }

  return filterImageEditSourceImages(urls)
}

/**
 * Returns the most recent image the assistant generated anywhere in the
 * history, so a follow-up such as "make it darker" can edit it without the
 * user attaching it again. Files the user attached and assistant files that
 * were not generated by the image tool are ignored, and an image attached to
 * the latest user message, even one that cannot be edited, means the user
 * means that image, so no previous image is returned.
 */
export function findPreviousGeneratedImage(
  messages: UIMessage[],
): PreviousGeneratedImage | null {
  const latestUserMessage = messages.findLast((message) => {
    return message.role === 'user'
  })

  if (
    Array.isArray(latestUserMessage?.parts)
    && latestUserMessage.parts.some((part) => {
      return part.type === 'file'
        && normalizeMediaType(part.mediaType).startsWith('image/')
    })
  ) {
    return null
  }

  for (const message of messages.toReversed()) {
    if (message.role !== 'assistant' || !Array.isArray(message.parts)) {
      continue
    }

    for (const part of message.parts.toReversed()) {
      if (
        part.type !== 'file'
        || !isGeneratedFilePart(part)
        || !IMAGE_EDIT_SUPPORTED_MEDIA_TYPES.has(
          normalizeMediaType(part.mediaType),
        )
      ) {
        continue
      }

      const storageKey = extractLocalFileStorageKey(part.url)

      if (!storageKey) {
        continue
      }

      return {
        storageKey,
        filename: part.filename,
        mediaType: part.mediaType,
      }
    }
  }

  return null
}

function getImageGenerationToolDescription(
  mode: ImageGenerationToolMode,
  previousImageName?: string,
): string {
  if (mode === 'edit-attached') {
    return [
      'Edit the image or images the user attached and save the result to',
      'their private Besidka files. The attached image or images are sent to',
      'the image model as the source to edit. Write prompt as the edit',
      'instruction: state what to change and what to keep unchanged, rather',
      'than re-describing the whole scene. Pick the aspectRatio closest to',
      'the source image. Return the saved file produced by this tool; do not',
      'claim that image generation is unavailable.',
    ].join(' ')
  }

  if (mode === 'edit-previous-available') {
    const nameClause = previousImageName
      ? ` (${JSON.stringify(
        previousImageName.slice(0, MAX_PREVIOUS_IMAGE_NAME_LENGTH),
      )})`
      : ''

    return [
      'Generate one image from the user request and save it to their private',
      `Besidka files. An earlier image from this chat${nameClause} is`,
      'available to edit. Set editPreviousImage to true only when the user',
      'asks to change, refine, fix or continue that image, and set it to',
      'false or omit it for a new, unrelated image. If the user refers to a',
      'different earlier image, leave editPreviousImage off. When',
      'editPreviousImage is true, write prompt as the edit instruction: state what to change and',
      'what to keep unchanged, and pick the aspectRatio closest to the',
      'earlier image. Otherwise use the full visual request as prompt. Return',
      'the saved file produced by this tool; do not claim that image',
      'generation is unavailable.',
    ].join(' ')
  }

  return [
    'Generate one image from the user request and save it to their private',
    'Besidka files. Use the full visual request as prompt. Return the saved',
    'file produced by this tool; do not claim that image generation is',
    'unavailable.',
  ].join(' ')
}

async function loadPreviousImageSource(
  previousImage: PreviousImageSource,
): Promise<string> {
  const dataUrl = await previousImage.load()
  const [filteredImage] = dataUrl ? filterImageEditSourceImages([dataUrl]) : []

  if (!filteredImage) {
    throw new Error(SOURCE_IMAGE_UNAVAILABLE_MESSAGE)
  }

  return filteredImage
}

export function createImageGenerationTool(
  input: CreateImageGenerationToolInput,
) {
  let isExecutionClaimed = false
  const attachedSourceImages = input.sourceImages ?? []
  const previousImage = attachedSourceImages.length > 0
    ? undefined
    : input.previousImage
  const toolMode: ImageGenerationToolMode = attachedSourceImages.length > 0
    ? 'edit-attached'
    : previousImage ? 'edit-previous-available' : 'generate'
  const description = getImageGenerationToolDescription(
    toolMode,
    previousImage?.name,
  )

  async function* execute(
    { prompt, aspectRatio, fileName, editPreviousImage }: ImageGenerationInput,
  ): AsyncGenerator<ImageGenerationToolOutput> {
    if (isExecutionClaimed) {
      throw createError({
        code: 'generation-busy',
        message: 'This image request has already been started.',
        status: 409,
        why: 'A model attempted to run the same image tool more than once.',
        fix: 'Send a new message if you want another image.',
      })
    }

    isExecutionClaimed = true

    const startedAt = Date.now()
    const shouldEditPrevious = editPreviousImage === true && !!previousImage
    const editSource: ImageEditSource = attachedSourceImages.length > 0
      ? 'attached'
      : shouldEditPrevious ? 'previous' : 'none'
    const generationMode = editSource === 'none' ? 'generate' : 'edit'
    let lease: ImageGenerationLease | undefined
    let isAtProvider = false

    try {
      await assertGeneratedImageStorageAvailable(input.userId)
      lease = await acquireImageGenerationLease(input.userId)

      yield { status: 'generating' }

      let sourceImages = attachedSourceImages

      if (editSource === 'previous' && previousImage) {
        sourceImages = [await loadPreviousImageSource(previousImage)]
      }

      isAtProvider = true

      const result = await generateImage({
        model: input.imageModel,
        prompt: sourceImages.length > 0
          ? { images: sourceImages, text: prompt }
          : prompt,
        n: 1,
        maxImagesPerCall: 1,
        maxRetries: 0,
        ...getProviderGenerationOptions(
          input.provider,
          aspectRatio,
        ),
      })

      isAtProvider = false

      if (input.keyScope) {
        await recordKeyUsage({
          scope: input.keyScope,
          provider: input.provider,
          feature: 'images',
          model: input.model,
          cost: getImageGenerationCost(input.model, aspectRatio) ?? null,
        })
      }

      const image = result.image
      const validatedImage = validateGeneratedImage(
        image.uint8Array,
        image.mediaType,
      )
      const markedImage = markAiGeneratedImage({
        data: validatedImage.data,
        mediaType: validatedImage.mediaType,
        model: input.model,
        isEdit: generationMode === 'edit',
        maxBytes: MAX_GENERATED_IMAGE_BYTES,
      })

      yield { status: 'saving' }

      const persistedFile = await persistFile({
        userId: input.userId,
        organizationId: input.organizationId,
        fileName: buildGeneratedImageFileName(
          fileName || prompt,
          validatedImage.mediaType,
        ),
        mediaType: validatedImage.mediaType,
        fileData: markedImage.data,
        source: 'assistant',
        originProvider: input.provider,
        originModel: input.model,
        generationCost: getImageGenerationCost(input.model, aspectRatio),
        googleDerivedAt: input.isGoogleDerived?.() ? new Date() : null,
        logger: input.logger,
      })
      const url = `/files/${persistedFile.storageKey}`

      input.logger.set({
        imageGeneration: {
          status: 'ready',
          durationMs: Date.now() - startedAt,
          size: persistedFile.size,
          warnings: result.warnings.length,
        },
        attributes: {
          imageGeneration: {
            provider: input.provider,
            model: input.model,
            mode: generationMode,
            source: editSource,
            sourceImages: sourceImages.length,
            mediaType: persistedFile.type,
            provenance: markedImage.marking,
            usage: result.usage,
          },
        },
      })

      input.onGenerated?.({ aspectRatio })

      yield {
        status: 'ready',
        file: {
          id: persistedFile.id,
          storageKey: persistedFile.storageKey,
          name: persistedFile.name,
          size: persistedFile.size,
          type: persistedFile.type,
          source: persistedFile.source,
          url,
          downloadUrl: `${url}?download=1`,
        },
        provider: input.provider,
        model: input.model,
      }
    } catch (exception) {
      if (isAtProvider && input.keyScope) {
        await recordKeyError({
          scope: input.keyScope,
          provider: input.provider,
          feature: 'images',
          model: input.model,
        }, exception)
      }

      const safeError = getSafeImageGenerationError(
        exception,
        input.provider,
      )

      input.logger.set({
        imageGeneration: {
          status: 'failed',
          durationMs: Date.now() - startedAt,
          providerStatus: safeError.providerStatus,
          providerRequestId: safeError.providerRequestId,
          requestId: input.requestId,
        },
        attributes: {
          imageGeneration: {
            provider: input.provider,
            model: input.model,
            mode: generationMode,
            source: editSource,
            errorCode: safeError.code,
          },
        },
      })

      throw createError({
        code: safeError.code,
        message: safeError.message,
        status: safeError.status,
        why: safeError.why,
        fix: safeError.fix,
      })
    } finally {
      if (lease) {
        try {
          await releaseImageGenerationLease(lease)
        } catch {
          input.logger.set({
            imageGenerationLease: {
              status: 'release-failed',
              errorCode: 'lease-release-failed',
            },
          })
        }
      }
    }
  }

  if (previousImage) {
    return tool({
      description,
      inputSchema: editPreviousImageInputSchema,
      execute,
    })
  }

  return tool({
    description,
    inputSchema: generateImageInputSchema,
    execute,
  })
}

async function assertGeneratedImageStorageAvailable(
  userId: number,
): Promise<void> {
  const policy = await getEffectiveUserFilePolicy(userId)
  const usedBytes = await getUserStorageUsageBytes(userId)
  const remainingBytes = Math.max(policy.maxStorageBytes - usedBytes, 0)

  if (remainingBytes >= MAX_GENERATED_IMAGE_BYTES) {
    return
  }

  throw createError({
    message: 'Not enough storage space to generate an image.',
    status: 400,
    why: 'Image generation requires at least 10 MB of available file storage.',
    fix: 'Free space on the Storage page, then try again.',
  })
}

export function getProviderGenerationOptions(
  provider: ImageGenerationProvider,
  aspectRatio: ImageGenerationAspectRatio,
): Pick<GenerateImageOptions, 'size' | 'aspectRatio' | 'providerOptions'> {
  if (provider === 'openai') {
    const providerOptions = {
      quality: 'medium',
      outputFormat: 'webp',
      outputCompression: 85,
    } satisfies OpenAIImageModelGenerationOptions

    return {
      size: getOpenAIImageSize(aspectRatio),
      providerOptions: {
        openai: providerOptions,
      },
    } as const
  }

  if (provider === 'xai') {
    /**
     * xAI's image model rejects the `size` option outright (the provider
     * emits an unsupported-setting warning: "This model does not support
     * the `size` option. Use `aspectRatio` instead."), so this is the one
     * image provider that takes the top-level `aspectRatio` and nothing
     * else. Deliberately no `providerOptions.xai` here: xAI's own docs for
     * `grok-imagine-image-2.0` only accept `quality: 'low' | 'medium' |
     * 'auto'` — NOT `'high'`, despite the AI SDK's TypeScript type
     * (`XaiImageModelOptions`) listing `'high'` as a valid literal. The SDK
     * passes `quality` straight through without validating it against the
     * specific model, so setting `'high'` type-checks but 400s at request
     * time against a real key — a failure mode no test in this repo can
     * catch. `resolution` isn't an xAI request parameter at all (only
     * `aspect_ratio`, `quality`, `output_format`, `sync_mode`, `user` are
     * documented) and does nothing if sent. Omitting the object leaves
     * xAI's default `quality: 'auto'`, which resolves to `'low'` for
     * generation — confirm with a live key that this is the tier
     * `flatImageGenerationCostUsdByModelId`'s flat per-image rate ($0.04 for
     * `grok-imagine-image-2.0`, $0.02 for `grok-imagine-image`) actually
     * bills.
     * @see https://ai-sdk.dev/providers/ai-sdk-providers/xai#image-models
     */
    return {
      aspectRatio,
    } as const
  }

  const providerOptions = {
    imageConfig: {
      aspectRatio,
      imageSize: '1K',
    },
  } satisfies GoogleLanguageModelOptions

  return {
    aspectRatio,
    providerOptions: {
      google: providerOptions,
    },
  } as const
}

function getOpenAIImageSize(
  aspectRatio: ImageGenerationAspectRatio,
): '1024x1024' | '1024x1536' | '1536x1024' {
  if (aspectRatio === '2:3') {
    return '1024x1536'
  }

  if (aspectRatio === '3:2') {
    return '1536x1024'
  }

  return '1024x1024'
}

export interface ValidatedGeneratedImage {
  data: Uint8Array
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp'
}

export function validateGeneratedImage(
  data: Uint8Array,
  declaredMediaType: string,
): ValidatedGeneratedImage {
  if (data.byteLength === 0 || data.byteLength > MAX_GENERATED_IMAGE_BYTES) {
    throw createError({
      message: 'The generated image could not be saved.',
      status: 502,
      why: data.byteLength === 0
        ? 'The provider returned an empty image.'
        : 'The provider returned an image larger than 10 MB.',
      fix: 'Try a simpler prompt or a different provider.',
    })
  }

  const detectedMediaType = detectGeneratedImageMediaType(data)
  const normalizedDeclaredMediaType = normalizeMediaType(declaredMediaType)

  if (
    !detectedMediaType
    || normalizedDeclaredMediaType !== detectedMediaType
  ) {
    throw createError({
      message: 'The generated image could not be saved.',
      status: 502,
      why: 'The provider returned an unsupported or malformed image.',
      fix: 'Try the request again or use a different provider.',
    })
  }

  return {
    data,
    mediaType: detectedMediaType,
  }
}

function detectGeneratedImageMediaType(
  data: Uint8Array,
): ValidatedGeneratedImage['mediaType'] | null {
  if (isValidPng(data)) {
    return 'image/png'
  }

  if (isValidJpeg(data)) {
    return 'image/jpeg'
  }

  if (isValidWebP(data)) {
    return 'image/webp'
  }

  return null
}

function isValidPng(data: Uint8Array): boolean {
  const hasSignature = data.length >= 45
    && data[0] === 0x89
    && data[1] === 0x50
    && data[2] === 0x4e
    && data[3] === 0x47
    && data[4] === 0x0d
    && data[5] === 0x0a
    && data[6] === 0x1a
    && data[7] === 0x0a

  if (!hasSignature) {
    return false
  }

  let offset = 8
  let hasHeader = false
  let hasImageData = false

  while (offset + 12 <= data.length) {
    const chunkLength = readUint32BigEndian(data, offset)
    const chunkEnd = offset + 12 + chunkLength

    if (chunkEnd > data.length) {
      return false
    }

    const chunkType = readAscii(data, offset + 4, 4)

    if (!hasHeader) {
      if (chunkType !== 'IHDR' || chunkLength !== 13) {
        return false
      }

      const width = readUint32BigEndian(data, offset + 8)
      const height = readUint32BigEndian(data, offset + 12)

      if (!hasValidImageDimensions(width, height)) {
        return false
      }

      hasHeader = true
    } else if (chunkType === 'IHDR') {
      return false
    }

    if (chunkType === 'IDAT' && chunkLength > 0) {
      hasImageData = true
    }

    if (chunkType === 'IEND') {
      return chunkLength === 0
        && hasHeader
        && hasImageData
        && chunkEnd === data.length
    }

    offset = chunkEnd
  }

  return false
}

function isValidJpeg(data: Uint8Array): boolean {
  const hasContainerMarkers = data.length >= 16
    && data[0] === 0xff
    && data[1] === 0xd8
    && data[data.length - 2] === 0xff
    && data[data.length - 1] === 0xd9

  if (!hasContainerMarkers) {
    return false
  }

  let offset = 2
  let hasFrame = false

  while (offset < data.length - 2) {
    if (data[offset] !== 0xff) {
      return false
    }

    while (data[offset] === 0xff) {
      offset += 1
    }

    const marker = data[offset]

    if (marker === undefined || marker === 0x00 || marker === 0xd8) {
      return false
    }

    offset += 1

    if (marker === 0xd9) {
      return false
    }

    if (marker >= 0xd0 && marker <= 0xd7) {
      continue
    }

    if (marker === 0x01) {
      continue
    }

    if (offset + 2 > data.length - 2) {
      return false
    }

    const segmentLength = readUint16BigEndian(data, offset)
    const segmentEnd = offset + segmentLength

    if (segmentLength < 2 || segmentEnd > data.length - 2) {
      return false
    }

    if (isJpegFrameMarker(marker)) {
      if (segmentLength < 7) {
        return false
      }

      const height = readUint16BigEndian(data, offset + 3)
      const width = readUint16BigEndian(data, offset + 5)

      if (!hasValidImageDimensions(width, height)) {
        return false
      }

      hasFrame = true
    }

    if (marker === 0xda) {
      return hasFrame && segmentEnd < data.length - 2
    }

    offset = segmentEnd
  }

  return false
}

function isJpegFrameMarker(marker: number): boolean {
  return [
    0xc0,
    0xc1,
    0xc2,
    0xc3,
    0xc5,
    0xc6,
    0xc7,
    0xc9,
    0xca,
    0xcb,
    0xcd,
    0xce,
    0xcf,
  ].includes(marker)
}

function isValidWebP(data: Uint8Array): boolean {
  if (
    data.length < 26
    || readAscii(data, 0, 4) !== 'RIFF'
    || readAscii(data, 8, 4) !== 'WEBP'
    || readUint32LittleEndian(data, 4) + 8 !== data.length
  ) {
    return false
  }

  let offset = 12
  let hasDimensions = false
  let hasImageData = false

  while (offset + 8 <= data.length) {
    const chunkType = readAscii(data, offset, 4)
    const chunkLength = readUint32LittleEndian(data, offset + 4)
    const chunkDataOffset = offset + 8
    const chunkEnd = chunkDataOffset + chunkLength
    const paddedChunkEnd = chunkEnd + (chunkLength % 2)

    if (paddedChunkEnd > data.length) {
      return false
    }

    if (chunkType === 'VP8X') {
      if (chunkLength < 10) {
        return false
      }

      const width = readUint24LittleEndian(data, chunkDataOffset + 4) + 1
      const height = readUint24LittleEndian(data, chunkDataOffset + 7) + 1

      if (!hasValidImageDimensions(width, height)) {
        return false
      }

      hasDimensions = true
    }

    if (chunkType === 'VP8 ') {
      if (
        chunkLength <= 10
        || data[chunkDataOffset + 3] !== 0x9d
        || data[chunkDataOffset + 4] !== 0x01
        || data[chunkDataOffset + 5] !== 0x2a
      ) {
        return false
      }

      const width = readUint16LittleEndian(data, chunkDataOffset + 6) & 0x3fff
      const height = readUint16LittleEndian(data, chunkDataOffset + 8) & 0x3fff

      if (!hasValidImageDimensions(width, height)) {
        return false
      }

      hasDimensions = true
      hasImageData = true
    }

    if (chunkType === 'VP8L') {
      if (chunkLength <= 5 || data[chunkDataOffset] !== 0x2f) {
        return false
      }

      const first = data[chunkDataOffset + 1] || 0
      const second = data[chunkDataOffset + 2] || 0
      const third = data[chunkDataOffset + 3] || 0
      const fourth = data[chunkDataOffset + 4] || 0
      const width = 1 + first + ((second & 0x3f) << 8)
      const height = 1
        + (second >> 6)
        + (third << 2)
        + ((fourth & 0x0f) << 10)

      if (!hasValidImageDimensions(width, height)) {
        return false
      }

      hasDimensions = true
      hasImageData = true
    }

    if (chunkType === 'ANMF' && chunkLength >= 16) {
      hasImageData = true
    }

    offset = paddedChunkEnd
  }

  return offset === data.length && hasDimensions && hasImageData
}

function hasValidImageDimensions(width: number, height: number): boolean {
  return width > 0
    && height > 0
    && width <= MAX_GENERATED_IMAGE_DIMENSION
    && height <= MAX_GENERATED_IMAGE_DIMENSION
    && width * height <= MAX_GENERATED_IMAGE_PIXELS
}

function readAscii(
  data: Uint8Array,
  offset: number,
  length: number,
): string {
  return String.fromCharCode(...data.slice(offset, offset + length))
}

function readUint16BigEndian(data: Uint8Array, offset: number): number {
  return ((data[offset] || 0) << 8)
    | (data[offset + 1] || 0)
}

function readUint16LittleEndian(data: Uint8Array, offset: number): number {
  return (data[offset] || 0)
    | ((data[offset + 1] || 0) << 8)
}

function readUint24LittleEndian(data: Uint8Array, offset: number): number {
  return (data[offset] || 0)
    | ((data[offset + 1] || 0) << 8)
    | ((data[offset + 2] || 0) << 16)
}

function readUint32BigEndian(data: Uint8Array, offset: number): number {
  return (
    ((data[offset] || 0) * 0x1000000)
    + ((data[offset + 1] || 0) << 16)
    + ((data[offset + 2] || 0) << 8)
    + (data[offset + 3] || 0)
  )
}

function readUint32LittleEndian(data: Uint8Array, offset: number): number {
  return (
    (data[offset] || 0)
    + ((data[offset + 1] || 0) << 8)
    + ((data[offset + 2] || 0) << 16)
    + ((data[offset + 3] || 0) * 0x1000000)
  )
}

function buildGeneratedImageFileName(
  value: string,
  mediaType: ValidatedGeneratedImage['mediaType'],
): string {
  const extension = getPreferredFileExtension(mediaType)
  const withoutExtension = value.replace(/\.[a-z0-9]{1,8}$/i, '')
  const baseName = withoutExtension
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)

  return `${baseName || 'generated-image'}.${extension}`
}
