import type { UIMessage } from 'ai'
import type { ImageGenerationProvider } from '#shared/types/image-generation.d'
import { extractLocalFileStorageKey } from '#shared/utils/files'
import {
  getOwnedGeneratedImageFilesByStorageKeys,
  type OwnedGeneratedImageFile,
} from '~~/server/utils/files/file-governance'

const IMAGE_MEDIA_TYPE_PREFIX = 'image/'

// Images only: a stored Office, PDF or other file a reply made (Run code)
// stays a plain `file` part, which the output file cards read, live and
// after a reload alike.
//
// Owner-chat use only. Never call this from the public shared-chat endpoint,
// and never call it after hideFileParts() there: it turns a redacted `file`
// placeholder back into a `tool-generate_image` part, which is not a `file`
// type and would bypass the showFiles:false redaction entirely.
export async function reconstructGeneratedImageParts<
  TMessage extends { parts: UIMessage['parts'] },
>(
  messages: TMessage[],
  userId: number,
): Promise<TMessage[]> {
  const storageKeys = collectFileStorageKeys(messages)
  const generatedFiles = await getOwnedGeneratedImageFilesByStorageKeys(
    userId,
    storageKeys,
  )

  if (generatedFiles.size === 0) {
    return messages
  }

  const imageGenerationProviders = getImageGenerationProviders()

  return messages.map((message) => {
    const rewrittenParts = message.parts.map((part) => {
      if (part.type !== 'file') {
        return part
      }

      const storageKey = extractLocalFileStorageKey(part.url)
      const generatedFile = storageKey
        ? generatedFiles.get(storageKey)
        : undefined

      if (!generatedFile) {
        return part
      }

      if (!generatedFile.type.startsWith(IMAGE_MEDIA_TYPE_PREFIX)) {
        return part
      }

      if (!hasOriginMetadata(generatedFile, imageGenerationProviders)) {
        return part
      }

      return buildGeneratedImageToolPart(generatedFile)
    })

    return {
      ...message,
      parts: rewrittenParts,
    }
  })
}

function collectFileStorageKeys<
  TMessage extends { parts: UIMessage['parts'] },
>(messages: TMessage[]): string[] {
  const storageKeys = new Set<string>()

  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type !== 'file') {
        continue
      }

      const storageKey = extractLocalFileStorageKey(part.url)

      if (storageKey) {
        storageKeys.add(storageKey)
      }
    }
  }

  return Array.from(storageKeys)
}

/**
 * Reconstruction only ever produces a `tool-generate_image` part, which the
 * client's `getGenerateImageOutput()` (`app/utils/generated-images.ts`)
 * renders only for a provider `getImageGenerationProviders()` recognizes —
 * the direct providers with a real `generate_image` tool, derived from the
 * curated catalog. A gateway-origin file (`originProvider: 'openrouter'`/
 * `'vercel-gateway'`, written by `persistGatewayGeneratedImageParts` in
 * `assistant-files.ts`) has no tool behind it at all; letting it through
 * this allowlist would rewrite an already-correctly-rendering plain `file`
 * part into a `tool-generate_image` part the client rejects and renders as
 * nothing, making the image silently vanish on reload.
 */
function hasOriginMetadata(
  file: OwnedGeneratedImageFile,
  imageGenerationProviders: ImageGenerationProvider[],
): file is OwnedGeneratedImageFile & {
  originProvider: ImageGenerationProvider
  originModel: string
} {
  return file.originProvider !== null
    && imageGenerationProviders.includes(
      file.originProvider as ImageGenerationProvider,
    )
    && file.originModel !== null
}

function buildGeneratedImageToolPart(
  file: OwnedGeneratedImageFile & {
    originProvider: string
    originModel: string
  },
): UIMessage['parts'][number] {
  return {
    type: 'tool-generate_image',
    toolCallId: `reconstructed-${file.id}`,
    state: 'output-available',
    input: {},
    output: {
      status: 'ready',
      provider: file.originProvider,
      model: file.originModel,
      file: {
        id: file.id,
        storageKey: file.storageKey,
        name: file.name,
        size: file.size,
        type: file.type,
        source: 'assistant',
        url: `/files/${file.storageKey}`,
        downloadUrl: `/files/${file.storageKey}?download=1`,
      },
    },
  } as UIMessage['parts'][number]
}
