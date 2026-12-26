import type { KnowledgeReadingKind } from '#shared/utils/project-knowledge-reading'
import { KNOWLEDGE_READING } from '#shared/utils/project-knowledge-reading'

export interface KnowledgePageImages {
  totalPages: number
  /** The JPEG of one page (from 1) as base64, without the data URL prefix. */
  renderPage: (page: number) => Promise<string>
  close: () => Promise<void>
}

const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,'
const JPEG_QUALITIES = [KNOWLEDGE_READING.jpegQuality, 0.6, 0.4] as const

/**
 * The size a picture is sent in: the longest side is at most
 * `KNOWLEDGE_READING.maxImageEdge`, and a small picture is never made bigger
 * unless `canEnlarge` is set (a PDF page has no pixel size of its own).
 */
export function fitKnowledgePageSize(
  size: { width: number, height: number },
  { canEnlarge = false }: { canEnlarge?: boolean } = {},
): { width: number, height: number, scale: number } {
  const longestEdge = Math.max(size.width, size.height, 1)
  const fittingScale = KNOWLEDGE_READING.maxImageEdge / longestEdge
  const scale = canEnlarge ? fittingScale : Math.min(1, fittingScale)

  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
    scale,
  }
}

async function toLimitedJpeg(
  encode: (quality: number) => string | Promise<string>,
): Promise<string> {
  for (const quality of JPEG_QUALITIES) {
    const dataUrl = await encode(quality)

    if (!dataUrl.startsWith(JPEG_DATA_URL_PREFIX)) {
      throw new Error('This browser could not make a picture of the page')
    }

    const image = dataUrl.slice(JPEG_DATA_URL_PREFIX.length)

    if (image.length <= KNOWLEDGE_READING.maxImageBase64Chars) {
      return image
    }
  }

  throw new Error('The picture of this page is too large')
}

async function openPdf(blob: Blob): Promise<KnowledgePageImages> {
  const { getDocumentProxy, renderPageAsImage } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()))

  return {
    totalPages: pdf.numPages,
    async renderPage(pageNumber) {
      const page = await pdf.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1 })
      const { scale } = fitKnowledgePageSize(viewport, { canEnlarge: true })

      try {
        return await toLimitedJpeg((quality) => {
          return renderPageAsImage(pdf, pageNumber, {
            scale,
            format: 'jpeg',
            quality,
            toDataURL: true,
          })
        })
      } finally {
        page.cleanup()
      }
    },
    async close() {
      await pdf.loadingTask.destroy()
    },
  }
}

async function openImage(blob: Blob): Promise<KnowledgePageImages> {
  const bitmap = await createImageBitmap(blob)

  return {
    totalPages: 1,
    async renderPage() {
      const { width, height } = fitKnowledgePageSize(bitmap)
      const canvas = document.createElement('canvas')

      canvas.width = width
      canvas.height = height

      const context = canvas.getContext('2d')

      if (!context) {
        throw new Error('This browser could not read the image')
      }

      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.drawImage(bitmap, 0, 0, width, height)

      return await toLimitedJpeg((quality) => {
        return canvas.toDataURL('image/jpeg', quality)
      })
    },
    async close() {
      bitmap.close()
    },
  }
}

/**
 * Opens a scanned PDF or an image in the browser and turns its pages into
 * JPEG pictures, one page at a time. The canvas needs the DOM, so this runs
 * on the main thread and never on the server.
 */
export async function openKnowledgePageImages(
  blob: Blob,
  kind: KnowledgeReadingKind,
): Promise<KnowledgePageImages> {
  if (import.meta.server) {
    throw new Error('Page pictures are made in the browser only')
  }

  return kind === 'image' ? await openImage(blob) : await openPdf(blob)
}
