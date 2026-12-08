import type { InjectionKey, Ref } from 'vue'

/**
 * The image URLs of the document an outline preview shows, keyed by the
 * spec's `fileId`. `ChatDocumentPreview` provides them and the block and
 * slide components read them, so nested blocks need no prop drilling. An id
 * with no URL keeps the text placeholder.
 */
const DOCUMENT_IMAGE_URLS: InjectionKey<Readonly<Ref<Record<string, string>>>>
  = Symbol('document-image-urls')

export function provideDocumentImageUrls(
  urls: Readonly<Ref<Record<string, string>>>,
): void {
  provide(DOCUMENT_IMAGE_URLS, urls)
}

export function useDocumentImageUrl(
  fileId: () => string,
): ComputedRef<string | null> {
  const urls = inject(DOCUMENT_IMAGE_URLS, null)

  return computed<string | null>(() => {
    return urls?.value[fileId()] ?? null
  })
}
