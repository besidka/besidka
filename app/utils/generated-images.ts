import type { FileUIPart, UIMessage } from 'ai'
import type { ChatErrorCode } from '#shared/types/chat-errors.d'
import type {
  GeneratedImageFile,
  ImageGenerationToolOutput,
} from '#shared/types/image-generation.d'
import {
  getOrganizationImageFailureText,
} from '#shared/utils/chat-failure-text'
import { dropRepeatedDocumentParts } from '~/utils/document-parts'
import {
  getPreferredFileExtension,
  isEditedFileUrl,
  isHiddenFilePart,
} from '#shared/utils/files'
import {
  getFileDownloadUrl,
  getFileUrl,
  getSafeFileLinks,
  isImageFile,
} from '~/utils/files'

const MAX_GENERATED_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_IMAGE_GENERATION_ERROR_LENGTH = 4096
const MAX_FILE_NAME_LENGTH = 120
const MAX_MODEL_NAME_LENGTH = 128
const safeFileIdPattern = /^[A-Za-z0-9_-]{1,128}$/
const safeStorageKeyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/
const acceptedImageTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])
const genericImageGenerationFailureText = [
  'The image provider could not generate this image.',
  'Revise the prompt or try a different provider.',
].join(' ')
const safeFailureReferencePattern = /^[A-Za-z0-9_.:-]{1,128}$/
const imageGenerationFailureTextByCode = new Map<ChatErrorCode, string>([
  [
    'generation-busy',
    [
      'Please wait a few seconds before generating another image.',
      'Only one image generates at a time per account, with a short',
      'cooldown between images.',
    ].join(' '),
  ],
  [
    'storage-quota',
    [
      'Not enough storage space to generate an image.',
      'Delete files in the file manager, then try again.',
    ].join(' '),
  ],
  [
    'provider-safety',
    [
      'The provider could not generate this image.',
      'Revise the prompt and try again.',
    ].join(' '),
  ],
  [
    'invalid-provider-output',
    [
      'The generated image could not be saved.',
      'Try the request again or use a different provider.',
    ].join(' '),
  ],
  [
    'image-save-failed',
    [
      'The generated image could not be saved.',
      'Try again. If it keeps failing, contact support.',
    ].join(' '),
  ],
  [
    'source-image-unavailable',
    [
      'The earlier image is no longer available to edit.',
      'Attach it again, then try again.',
    ].join(' '),
  ],
  [
    'provider-rate-limit',
    [
      'Image generation is temporarily rate limited.',
      'Wait a moment, then try again.',
    ].join(' '),
  ],
  [
    'provider-quota-exceeded',
    [
      'The image provider quota has been exceeded.',
      'Check provider billing or use another saved provider key.',
    ].join(' '),
  ],
  [
    'provider-auth',
    [
      'The image provider rejected the saved API key.',
      'Update the provider key in settings, then try again.',
    ].join(' '),
  ],
  [
    'provider-model-restricted',
    [
      'Your gateway account can\'t use this model.',
      'Add paid credits to your gateway account, or choose a different',
      'model.',
    ].join(' '),
  ],
  [
    'provider-unavailable',
    [
      'The image provider is temporarily unavailable.',
      'Try again later or use a different provider.',
    ].join(' '),
  ],
])

export interface GenerateImageToolPart {
  type: 'tool-generate_image'
  state?: string
  input?: unknown
  output?: unknown
  errorText?: string
}

export function getGenerateImageToolPart(
  part: unknown,
): GenerateImageToolPart | null {
  if (!part || typeof part !== 'object') {
    return null
  }

  const candidate = part as Partial<GenerateImageToolPart>

  if (candidate.type !== 'tool-generate_image') {
    return null
  }

  return candidate as GenerateImageToolPart
}

export function getGenerateImageOutput(
  part: unknown,
): ImageGenerationToolOutput | null {
  const toolPart = getGenerateImageToolPart(part)
  const value = toolPart?.output

  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Record<string, unknown>

  if (candidate.status === 'generating' || candidate.status === 'saving') {
    return { status: candidate.status }
  }

  if (candidate.status !== 'ready') {
    return null
  }

  if (!isImageGenerationProviderCandidate(candidate.provider)) {
    return null
  }

  if (!isSafeModelName(candidate.model)) {
    return null
  }

  const file = getValidatedGeneratedImageFile(candidate.file)

  if (!file) {
    return null
  }

  return {
    status: 'ready',
    provider: candidate.provider,
    model: candidate.model,
    file,
  }
}

export function getImageGenerationFailureText(errorText: unknown): string {
  if (
    typeof errorText !== 'string'
    || errorText.length > MAX_IMAGE_GENERATION_ERROR_LENGTH
  ) {
    return genericImageGenerationFailureText
  }

  try {
    const parsedError = JSON.parse(errorText) as unknown

    if (
      !parsedError
      || typeof parsedError !== 'object'
      || Array.isArray(parsedError)
    ) {
      return genericImageGenerationFailureText
    }

    const record = parsedError as Record<string, unknown>
    const code = record.code
    const reference = getImageGenerationFailureReference(record)

    if (typeof code !== 'string') {
      return genericImageGenerationFailureText
    }

    const text = getOrganizationImageFailureText(code, record.keyOwner)
      || imageGenerationFailureTextByCode.get(code as ChatErrorCode)
      || genericImageGenerationFailureText

    return reference ? `${text} (ref: ${reference})` : text
  } catch {
    return genericImageGenerationFailureText
  }
}

function getImageGenerationFailureReference(
  record: Record<string, unknown>,
): string | undefined {
  const reference = record.providerRequestId || record.requestId

  return typeof reference === 'string'
    && safeFailureReferencePattern.test(reference)
    ? reference
    : undefined
}

export function isVisibleGenerateImageToolPart(part: unknown): boolean {
  const toolPart = getGenerateImageToolPart(part)

  if (!toolPart) {
    return false
  }

  if (toolPart.state === 'output-error') {
    return true
  }

  if (
    toolPart.state === 'input-streaming'
    || toolPart.state === 'input-available'
  ) {
    return true
  }

  return getGenerateImageOutput(toolPart) !== null
}

// Some models call generate_image more than once in one turn despite the
// tool being forced to a single choice - the redundant call's execute() sees
// the tool already claimed and fails instantly with generation-busy while
// the real call keeps streaming toward a result. Once that message has any
// other generate_image part that is not itself an error, a failed part in
// the same message is a redundant-call artifact, not a real failure, so it
// stays hidden for the rest of the turn instead of sitting next to the
// successful result.
function hasNonFailedSiblingGenerateImagePart(
  message: UIMessage,
  part: unknown,
): boolean {
  return message.parts.some((candidate) => {
    if (candidate === part) {
      return false
    }

    const candidateToolPart = getGenerateImageToolPart(candidate)

    return candidateToolPart !== null
      && candidateToolPart.state !== 'output-error'
  })
}

export function shouldRenderGenerateImageToolPart(
  message: UIMessage,
  part: unknown,
): boolean {
  if (
    message.role !== 'assistant'
    || !isVisibleGenerateImageToolPart(part)
  ) {
    return false
  }

  const toolPart = getGenerateImageToolPart(part)

  if (
    toolPart?.state === 'output-error'
    && hasNonFailedSiblingGenerateImagePart(message, part)
  ) {
    return false
  }

  const output = getGenerateImageOutput(part)
  const generatedFile = output?.status === 'ready' ? output.file : null

  if (!generatedFile) {
    return true
  }

  const storageUrl = getFileUrl(generatedFile.storageKey)

  return !message.parts.some((candidate) => {
    if (candidate.type !== 'file') {
      return false
    }

    const [candidateUrl] = candidate.url.split('?')

    return candidateUrl === storageUrl
  })
}

/**
 * A gateway-generated image (OpenRouter/Vercel) has no tool wrapper — it
 * arrives as a plain AI SDK `file` UI part, either a live `data:` URL (tee'd
 * straight from the stream, before persistence rewrites it) or a persisted
 * `/files/...` URL once the chat reloads (see
 * `docs/providers/gateways.md`'s "Gateway image generation" section). An
 * assistant message can never legitimately carry a user-uploaded attachment
 * — attachments only ever exist on user messages — so any image `file` part
 * on an assistant message is model output by construction, independent of
 * whether persistence has already marked it with the `generated=1` query
 * param `isGeneratedFilePart` checks for (a live `data:` part predates that
 * marker entirely). `isHiddenFilePart` is excluded so a `showFiles: false`
 * shared-chat redaction still falls through to `ChatFiles`' existing hidden
 * placeholder instead of being claimed here.
 */
export function isAssistantGeneratedImageFilePart(
  message: Pick<UIMessage, 'role'>,
  part: unknown,
): boolean {
  if (message.role !== 'assistant' || !part || typeof part !== 'object') {
    return false
  }

  const candidate = part as Partial<FileUIPart>

  if (
    candidate.type !== 'file'
    || typeof candidate.mediaType !== 'string'
    || typeof candidate.url !== 'string'
    || isHiddenFilePart(candidate as { type: string, mediaType?: string })
  ) {
    return false
  }

  return isImageFile(candidate.mediaType)
}

/**
 * Mirrors the server-side selection rule in
 * `persistGatewayGeneratedImageParts` (`server/utils/files/assistant-files.ts`)
 * so a live-streamed Gemini turn renders the same image the reload will show
 * once persisted. Gemini can narrate image generation through one or more
 * intermediate THOUGHT images (`reasoning-file` UI parts, identical shape to
 * `file` but never matched by `isAssistantGeneratedImageFilePart`) before
 * the real answer arrives as a plain `file` part. While no `file` image has
 * streamed in yet, the last `reasoning-file` image is promoted to a `file`
 * part so it displays as a tentative answer; once a real `file` image
 * arrives, the promotion stops and only that image renders — matching the
 * settled, persisted state exactly. Non-assistant messages and messages
 * with no reasoning-file image are returned unchanged.
 */
export function getDisplayMessageParts(
  message: Pick<UIMessage, 'role' | 'parts'>,
): UIMessage['parts'] {
  const parts = promoteReasoningFileImage(message)

  return message.role === 'assistant' ? dropRepeatedDocumentParts(parts) : parts
}

function promoteReasoningFileImage(
  message: Pick<UIMessage, 'role' | 'parts'>,
): UIMessage['parts'] {
  if (message.role !== 'assistant') {
    return message.parts
  }

  const hasDeliveredFileImagePart = message.parts.some((part) => {
    return part.type === 'file' && isImageFile(part.mediaType)
  })

  if (hasDeliveredFileImagePart) {
    return message.parts
  }

  let lastReasoningFileImagePartIndex = -1

  message.parts.forEach((part, index) => {
    if (part.type === 'reasoning-file' && isImageFile(part.mediaType)) {
      lastReasoningFileImagePartIndex = index
    }
  })

  if (lastReasoningFileImagePartIndex === -1) {
    return message.parts
  }

  return message.parts.map((part, index) => {
    if (
      index !== lastReasoningFileImagePartIndex
      || part.type !== 'reasoning-file'
    ) {
      return part
    }

    const promotedFilePart: FileUIPart = {
      type: 'file',
      mediaType: part.mediaType,
      url: part.url,
      providerMetadata: part.providerMetadata,
    }

    return promotedFilePart
  })
}

/**
 * True when `part` renders as a `ChatGeneratedImage` card — either a
 * direct-provider tool call or a gateway/reasoning-file image — matching the
 * same `v-if` used to select `ChatGeneratedImage` in the message parts loop.
 */
export function isGeneratedImagePart(
  message: UIMessage,
  part: unknown,
): boolean {
  return (
    shouldRenderGenerateImageToolPart(message, part)
    || isAssistantGeneratedImageFilePart(message, part)
  )
}

/**
 * The file name of a `file` part. A Run code file streams its name in
 * `providerMetadata.besidka.filename`, because the stream's `file` chunk has
 * no `filename` field; the saved message gets the real `filename` back when
 * the reply is stored. Reading both keeps the name the same before and after
 * a reload.
 */
export function getFilePartName(part: {
  filename?: string
  providerMetadata?: unknown
}): string | undefined {
  const ownName = part.filename?.trim()

  if (ownName) {
    return ownName
  }

  const metadata = part.providerMetadata as
    | Record<string, Record<string, unknown> | undefined>
    | undefined
  const streamedName = metadata?.besidka?.filename

  return typeof streamedName === 'string' && streamedName.trim()
    ? streamedName.trim()
    : undefined
}

export interface AssistantGeneratedImageDisplay {
  imageUrl: string
  downloadUrl: string
  name: string
  /** Made from the user's own image (BES-577): "Edited with AI". */
  isEdited?: boolean
}

const safeGeneratedImageDataUrlPattern
  = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=?=?$/

/**
 * Resolves a gateway `file` part into safe display links, or `null` when the
 * URL is neither a well-formed inline image `data:` URL nor a URL
 * `getSafeFileLinks` can turn into a same-origin `/files/...` link (a
 * persisted image, including a shared-chat's tokenized copy). `null` tells
 * the caller to render the same failure card a tool-based generation failure
 * shows, instead of leaving a broken image or an "Unavailable" tile.
 */
export function resolveAssistantGeneratedImageDisplay(
  filePart: FileUIPart,
): AssistantGeneratedImageDisplay | null {
  const name = getFilePartName(filePart)
    || `generated-image.${getPreferredFileExtension(filePart.mediaType)}`

  if (safeGeneratedImageDataUrlPattern.test(filePart.url)) {
    return { imageUrl: filePart.url, downloadUrl: filePart.url, name }
  }

  const safeLinks = getSafeFileLinks(filePart.url)

  if (!safeLinks) {
    return null
  }

  return {
    imageUrl: safeLinks.openUrl,
    downloadUrl: safeLinks.downloadUrl,
    name,
    ...(isEditedFileUrl(filePart.url) ? { isEdited: true } : {}),
  }
}

export function shouldFitMessageBubble(
  message: Pick<UIMessage, 'role' | 'parts'>,
): boolean {
  if (message.role !== 'assistant') {
    return false
  }

  let hasImageContent = false

  for (const part of message.parts) {
    if (part.type === 'text') {
      if (part.text.trim()) {
        return false
      }

      continue
    }

    if (part.type === 'reasoning') {
      if (part.text.trim()) {
        return false
      }

      continue
    }

    if (part.type === 'step-start') {
      continue
    }

    if (part.type === 'file') {
      if (!part.mediaType.startsWith('image/') && !isHiddenFilePart(part)) {
        return false
      }

      hasImageContent = true

      continue
    }

    return false
  }

  if (!hasImageContent) {
    return false
  }

  const imageCount = message.parts.filter((part) => {
    return isAssistantGeneratedImageFilePart(message, part)
  }).length

  return imageCount < GENERATED_IMAGE_CAROUSEL_MIN
}

function getValidatedGeneratedImageFile(
  value: unknown,
): GeneratedImageFile | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Record<string, unknown>

  if (
    !isSafeFileId(candidate.id)
    || !isSafeStorageKey(candidate.storageKey)
    || !isSafeFileName(candidate.name)
    || !isSafeFileSize(candidate.size)
    || !isAcceptedImageType(candidate.type)
    || candidate.source !== 'assistant'
  ) {
    return null
  }

  return {
    id: candidate.id,
    storageKey: candidate.storageKey,
    name: candidate.name,
    size: candidate.size,
    type: candidate.type,
    source: candidate.source,
    url: getFileUrl(candidate.storageKey),
    downloadUrl: getFileDownloadUrl(candidate.storageKey),
  }
}

function isSafeFileId(value: unknown): value is string {
  return typeof value === 'string' && safeFileIdPattern.test(value)
}

function isSafeStorageKey(value: unknown): value is string {
  return typeof value === 'string'
    && value !== '.'
    && value !== '..'
    && safeStorageKeyPattern.test(value)
}

function isSafeFileName(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_FILE_NAME_LENGTH
    && value.trim() === value
    && !value.includes('/')
    && !value.includes('\\')
    && !hasControlCharacters(value)
}

function isSafeFileSize(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value > 0
    && value <= MAX_GENERATED_IMAGE_BYTES
}

function isAcceptedImageType(value: unknown): value is string {
  return typeof value === 'string' && acceptedImageTypes.has(value)
}

function isImageGenerationProviderCandidate(
  value: unknown,
): value is ImageGenerationProvider {
  return typeof value === 'string'
    && (getImageGenerationProviders() as string[]).includes(value)
}

function isSafeModelName(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_MODEL_NAME_LENGTH
    && value.trim() === value
    && !hasControlCharacters(value)
}

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const characterCode = character.charCodeAt(0)

    return characterCode <= 31 || characterCode === 127
  })
}

export const GENERATED_IMAGE_CAROUSEL_MIN = 3

export interface GroupedImageParts<Part> {
  parts: Part[]
  keys: string[]
  carousels: Map<Part, FileUIPart[]>
  gallery: Part[]
}

/**
 * The full-size view of one image of a reply: a ready `generate_image`
 * result or an image `file` part the reply made. `null` while the image is
 * still being made, after it failed, or when its URL is not safe to show.
 */
export function resolveGeneratedImagePreview(
  message: Pick<UIMessage, 'role'>,
  part: unknown,
): AssistantGeneratedImageDisplay | null {
  if (message.role !== 'assistant') {
    return null
  }

  const output = getGenerateImageOutput(part)

  if (output?.status === 'ready' && output.file) {
    return {
      imageUrl: getFileUrl(output.file.storageKey),
      downloadUrl: getFileDownloadUrl(output.file.storageKey),
      name: output.file.name,
    }
  }

  if (!isAssistantGeneratedImageFilePart(message, part)) {
    return null
  }

  return resolveAssistantGeneratedImageDisplay(part as FileUIPart)
}

/**
 * The images of one reply, in part order, that the full-size view can step
 * through with its previous and next buttons and the arrow keys (BES-571).
 */
export function getGeneratedImageGallery<Part>(
  message: Pick<UIMessage, 'role'>,
  parts: readonly Part[],
): Part[] {
  return parts.filter((part) => {
    return resolveGeneratedImagePreview(message, part) !== null
  })
}

/**
 * Collapses the images a reply made (Run code outputs, gateway images: the
 * `file` parts `isAssistantGeneratedImageFilePart` accepts) into one
 * carousel when there are at least `GENERATED_IMAGE_CAROUSEL_MIN` of them
 * (BES-564), so many images no longer make the reply a long column of
 * cards. The carousel takes the place of the first image, in part order,
 * and the other images leave the list together with their keys. The model
 * never places these parts inside its text, so their position carries no
 * meaning. `generate_image` tool parts are left alone: they have progress
 * and error states of their own.
 */
export function groupGeneratedImageParts<Part>(
  message: Pick<UIMessage, 'role'>,
  parts: readonly Part[],
  keys: readonly string[],
): GroupedImageParts<Part> {
  const imageParts = parts.filter((part) => {
    return isAssistantGeneratedImageFilePart(message, part)
  })
  const gallery = getGeneratedImageGallery(message, parts)

  if (imageParts.length < GENERATED_IMAGE_CAROUSEL_MIN) {
    return {
      parts: [...parts],
      keys: [...keys],
      carousels: new Map(),
      gallery,
    }
  }

  const [anchor] = imageParts
  const members = new Set<Part>(imageParts.slice(1))
  const groupedParts: Part[] = []
  const groupedKeys: string[] = []

  parts.forEach((part, index) => {
    if (members.has(part)) {
      return
    }

    groupedParts.push(part)
    groupedKeys.push(keys[index] ?? `part-${index}`)
  })

  return {
    parts: groupedParts,
    keys: groupedKeys,
    carousels: new Map([
      [anchor!, imageParts as unknown as FileUIPart[]],
    ]),
    gallery,
  }
}

export interface AiImageBadge {
  label: string
  title: string
  description: string
}

/**
 * The AI Act Art. 50 label on an AI image: "Edited with AI" when Run code
 * made it from the user's own image (BES-577), "AI-generated" otherwise.
 */
export function getAiImageBadge(isEdited: boolean): AiImageBadge {
  if (isEdited) {
    return {
      label: 'Edited with AI',
      title: 'Image edited with AI from your image',
      description: 'image edited with AI',
    }
  }

  return {
    label: 'AI-generated',
    title: 'Image generated by AI',
    description: 'image generated by AI',
  }
}
