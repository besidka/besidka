import type { UIMessage } from 'ai'
import { isHiddenFilePart } from '#shared/utils/files'
import { isDriveFileReference } from '#shared/utils/google-drive'
import { getSafeFileLinks } from '~/utils/files'

const DRIVE_LINK_PREFIX = 'https://drive.google.com/'

type DriveTileMessage = Pick<UIMessage, 'role' | 'parts'>

export function getDriveReferenceLink(link: string): string | null {
  return link.startsWith(DRIVE_LINK_PREFIX) ? link : null
}

/**
 * Pairs the `data-drive-file` parts of a user message with the file tiles
 * they belong to. The composer and the server put the reference of a Google
 * Drive copy right after its `file` part, so a reference is matched to the
 * part before it when that part is a visible local file and the reference
 * carries a link on the Drive host. Returns the Drive link by the index of
 * the matched file part, and the indexes of the references that matched.
 * A name-only reference of a public share has no link, so it never matches.
 */
export function matchDriveFileTiles(message: DriveTileMessage): {
  linksByFilePartIndex: Map<number, string>
  matchedReferenceIndexes: Set<number>
} {
  const linksByFilePartIndex = new Map<number, string>()
  const matchedReferenceIndexes = new Set<number>()

  if (message.role !== 'user') {
    return { linksByFilePartIndex, matchedReferenceIndexes }
  }

  message.parts.forEach((part, index) => {
    if (!isDriveFileReference(part)) {
      return
    }

    const link = getDriveReferenceLink(part.data.link)
    const filePartIndex = index - 1
    const filePart = message.parts[filePartIndex]

    if (
      !link
      || !filePart
      || filePart.type !== 'file'
      || isHiddenFilePart(filePart)
      || linksByFilePartIndex.has(filePartIndex)
      || !getSafeFileLinks(filePart.url)
    ) {
      return
    }

    linksByFilePartIndex.set(filePartIndex, link)
    matchedReferenceIndexes.add(index)
  })

  return { linksByFilePartIndex, matchedReferenceIndexes }
}
