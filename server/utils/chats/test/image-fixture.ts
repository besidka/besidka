import type { FileUIPart, TextUIPart, UIMessage } from 'ai'
import type {
  GeneratedImageFile,
  ImageGenerationReady,
} from '#shared/types/image-generation.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import {
  HIDDEN_FILE_MEDIA_TYPE,
  markUrlAsGeneratedFile,
} from '#shared/utils/files'

export const TEST_IMAGE_PROMPT: string
  = 'Generate an image of a mountain at sunset.'

export const TEST_IMAGE_REPLY: string
  = 'Here is your generated image of a mountain at sunset.'

export const TEST_IMAGE_USAGE: MessageUsage = {
  model: 'google/gemini-2.5-flash-image',
  provider: 'google',
  inputTokens: 24,
  outputTokens: 1290,
  totalTokens: 1314,
  inputCost: 0.0002,
  outputCost: 0.0193,
}

export const TEST_IMAGE_FIXTURE_STORAGE_KEY_SUFFIX: string
  = '-sunset-mountain.png'

export const TEST_IMAGE_FIXTURE_SIZE: number = 4760

export function isTestImageFixtureStorageKey(storageKey: string): boolean {
  return storageKey.endsWith(TEST_IMAGE_FIXTURE_STORAGE_KEY_SUFFIX)
}

function buildGenerateImageToolPart(
  idSeed: string,
): UIMessage['parts'][number] {
  const storageKey = `${idSeed}${TEST_IMAGE_FIXTURE_STORAGE_KEY_SUFFIX}`
  const file: GeneratedImageFile = {
    id: `${idSeed}-file`,
    storageKey,
    name: 'sunset-mountain.png',
    size: TEST_IMAGE_FIXTURE_SIZE,
    type: 'image/png',
    source: 'assistant',
    url: `/files/${storageKey}`,
    downloadUrl: `/files/${storageKey}?download=1`,
  }
  const output: ImageGenerationReady = {
    status: 'ready',
    provider: 'google',
    model: TEST_IMAGE_USAGE.model,
    file,
  }

  return {
    type: 'tool-generate_image',
    toolCallId: `${idSeed}-tool-call`,
    state: 'output-available',
    input: {
      prompt: TEST_IMAGE_PROMPT,
      aspectRatio: '3:2',
    },
    output,
  } as UIMessage['parts'][number]
}

export function buildTestImageAssistantParts(
  idSeed: string,
): Array<TextUIPart | UIMessage['parts'][number]> {
  return [
    buildGenerateImageToolPart(idSeed),
    {
      type: 'text',
      text: TEST_IMAGE_REPLY,
    },
  ]
}

// Deliberately a different shape from buildTestImageAssistantParts() above.
// server/utils/files/assistant-files.ts's normalizeGeneratedImageToolParts()
// rewrites a generated image's tool-generate_image part into a plain,
// markUrlAsGeneratedFile()-tagged `file` part before it's ever persisted, and
// server/api/v1/shared/[slug]/index.get.ts's filterPublicParts() strips tool
// parts from the public response — so a real shared-chat page only ever sees
// the `file` shape. Since app/utils/generated-images.ts's
// isAssistantGeneratedImageFilePart() now claims any image `file` part on an
// assistant message (not just live gateway sends), this renders through
// ChatGeneratedImage.vue's w-80 (320px) card on the shared page too, not
// ChatFiles.vue's size-48 (192px) thumbnail. Only /chats/test (personal
// chat) should use buildTestImageAssistantParts(); this is what /shared/test
// needs to faithfully reproduce the real shared-page layout.
export function buildTestSharedImageFileParts(idSeed: string): FileUIPart[] {
  const storageKey = `${idSeed}${TEST_IMAGE_FIXTURE_STORAGE_KEY_SUFFIX}`

  return [{
    type: 'file',
    mediaType: 'image/png',
    filename: 'sunset-mountain.png',
    url: markUrlAsGeneratedFile(`/files/${storageKey}`),
  }]
}

// A generated image's file part still falls back to ChatFiles.vue's narrow
// (192px) hidden-placeholder tile when server/utils/files/rewrite-share-file
// -urls.ts's hideFileParts() replaces it for a `showFiles: false` share
// (isHiddenFilePart() short-circuits before isAssistantGeneratedImageFilePart
// in ChatFiles.vue's parts computed). This is the one narrower-than-menu
// bubble left in the shared-page image flow after ChatGeneratedImage.vue
// took over the visible case, so it is what
// tests/e2e/shared/context-menu-clipping.spec.ts uses to keep covering
// ContextMenu's off-screen `right` fallback.
export function buildTestHiddenFilePart(): FileUIPart[] {
  return [{
    type: 'file',
    mediaType: HIDDEN_FILE_MEDIA_TYPE,
    filename: undefined,
    url: '',
  }]
}

export const TEST_RUN_CODE_IMAGES_COUNT: number = 6

export const TEST_RUN_CODE_IMAGES_REPLY: string
  = 'I cut the booklet into six step images with Run code.'

const TEST_RUN_CODE_IMAGES_LONG_NAME
  = 'step-6-assembled-booklet-cover-with-every-fold-and-the-final-trim-marks.png'

/**
 * A reply in which Run code saved several images: plain generated `file`
 * parts after the text, the shape persistence stores (BES-564). Every part
 * points at the fixture image under its own storage key, so `/files` serves
 * it in dev and CI and the carousel has distinct slides.
 */
export function buildTestRunCodeImageParts(
  idSeed: string,
): Array<TextUIPart | FileUIPart> {
  return [
    { type: 'text', text: TEST_RUN_CODE_IMAGES_REPLY },
    ...Array.from({ length: TEST_RUN_CODE_IMAGES_COUNT }, (_value, index) => {
      const storageKey = `${idSeed}-${index + 1}`
        + TEST_IMAGE_FIXTURE_STORAGE_KEY_SUFFIX

      return {
        type: 'file' as const,
        mediaType: 'image/png',
        filename: index === TEST_RUN_CODE_IMAGES_COUNT - 1
          ? TEST_RUN_CODE_IMAGES_LONG_NAME
          : `step-${index + 1}.png`,
        url: markUrlAsGeneratedFile(`/files/${storageKey}`),
      }
    }),
  ]
}
