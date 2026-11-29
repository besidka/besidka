import { parseError } from 'evlog'
import type { FileMetadata } from '#shared/types/files.d'
import {
  GOOGLE_DRIVE_PICK_QUERY_KEY,
  readGoogleDrivePickReturn,
} from '#shared/utils/google-drive-pick'
import { reportDriveLibraryImport } from '~/composables/google-drive-library'
import type { GoogleDrivePickSource } from '~/composables/google-drive-pick-context'

export const GOOGLE_DRIVE_PICK_DRAFT_KEY = 'google-drive-pick-draft'
export const GOOGLE_DRIVE_PICK_DRAFT_TTL_MS = 15 * 60 * 1000

export const GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_TITLE
  = 'Pick the files with the connected Google account'
export const GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_DESCRIPTION
  = 'Google Drive is connected to another Google account than the one you '
    + 'picked with.'
export const GOOGLE_DRIVE_PICK_ERROR_TITLE
  = 'Google Drive files could not be picked'
export const GOOGLE_DRIVE_PICK_ERROR_DESCRIPTION
  = 'Try again. If it keeps failing, reconnect Google Drive.'

export interface GoogleDrivePickDraft {
  path: string
  userId: string
  source: GoogleDrivePickSource
  text: string
  files: FileMetadata[]
  savedAt: number
}

function getStorage(): Storage | null {
  try {
    return window.sessionStorage ?? null
  } catch {
    return null
  }
}

function getLegacyStorage(): Storage | null {
  try {
    return window.localStorage ?? null
  } catch {
    return null
  }
}

/**
 * Removes any saved draft, including the localStorage entry earlier builds
 * wrote. Called on sign-out, on account deletion and on every app start
 * that is not a Google Picker return.
 */
export function clearGoogleDrivePickDraft(): void {
  for (const storage of [getStorage(), getLegacyStorage()]) {
    try {
      storage?.removeItem(GOOGLE_DRIVE_PICK_DRAFT_KEY)
    } catch {
      continue
    }
  }
}

function isAttachedFile(value: unknown): value is FileMetadata {
  if (!value || typeof value !== 'object') {
    return false
  }

  const candidate = value as Record<string, unknown>

  return typeof candidate.id === 'string'
    && typeof candidate.storageKey === 'string'
    && typeof candidate.name === 'string'
}

function isDraft(value: unknown): value is GoogleDrivePickDraft {
  if (!value || typeof value !== 'object') {
    return false
  }

  const candidate = value as Record<string, unknown>

  return typeof candidate.path === 'string'
    && typeof candidate.userId === 'string'
    && (candidate.source === 'composer' || candidate.source === 'library')
    && typeof candidate.text === 'string'
    && Array.isArray(candidate.files)
    && candidate.files.every(isAttachedFile)
    && typeof candidate.savedAt === 'number'
}

/**
 * Keeps the composer's text and attached files in sessionStorage while the
 * whole page goes to Google's Picker and back in the same tab (BES-495).
 * One entry, for one signed-in user and one chat path, kept 15 minutes; a
 * newer pick replaces it.
 */
export function saveGoogleDrivePickDraft(
  draft: Omit<GoogleDrivePickDraft, 'savedAt'>,
  now: number = Date.now(),
): void {
  try {
    getStorage()?.setItem(
      GOOGLE_DRIVE_PICK_DRAFT_KEY,
      JSON.stringify({ ...draft, savedAt: now }),
    )
  } catch {
    return
  }
}

function readDraft(): string | null {
  try {
    return getStorage()?.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY) ?? null
  } catch {
    return null
  }
}

/**
 * Reads and removes the saved draft. It is returned only to the user who
 * saved it, for the chat path it was saved on and within 15 minutes;
 * anything else is dropped.
 */
export function takeGoogleDrivePickDraft(
  path: string,
  userId: string | undefined,
  now: number = Date.now(),
): GoogleDrivePickDraft | null {
  const raw = readDraft()
  clearGoogleDrivePickDraft()

  if (!raw || !userId) {
    return null
  }

  let value: unknown

  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }

  if (
    !isDraft(value)
    || value.path !== path
    || value.userId !== userId
  ) {
    return null
  }

  const ageMs = now - value.savedAt

  if (ageMs < 0 || ageMs > GOOGLE_DRIVE_PICK_DRAFT_TTL_MS) {
    return null
  }

  return value
}

async function importLibraryPick(pickId: string): Promise<boolean> {
  try {
    const response = await $fetch('/api/v1/google/drive/pick/result', {
      method: 'POST',
      body: { pickId },
    })

    reportDriveLibraryImport(response.results, (id) => {
      return response.items.find(item => item.id === id)?.name
    })

    return true
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Google Drive files could not be copied',
      parsedException.why,
    )

    return false
  }
}

/**
 * Finishes a redirect Picker run on the page Google sent the user back to
 * (BES-495). The only reader of `?google-drive-pick=`, because a pick id
 * works once: on mount it removes the parameter with `router.replace` and
 * restores the saved draft for this path. A pick id from the composer is
 * copied first (`importComposerPick`, the same attach path as the frame
 * Picker) and the draft is restored after it, so a Drive link in the
 * restored text finds its file attached and is not probed again. A pick id
 * from the file manager's Drive tab is copied into the library with the
 * tab's messages, then `onLibraryImported` runs. A cancel shows nothing;
 * another Google account and a failure show a message.
 */
export function useGoogleDrivePickReturn(options: {
  restoreDraft: (draft: GoogleDrivePickDraft) => void
  importComposerPick: (pickId: string) => Promise<void>
  onLibraryImported: () => void
}) {
  const route = useRoute()
  const router = useRouter()
  const { user } = useAuth()

  async function handleReturn() {
    const rawValue = route.query?.[GOOGLE_DRIVE_PICK_QUERY_KEY]

    if (rawValue === undefined) {
      return
    }

    const path = route.path
    const query = Object.fromEntries(
      Object.entries(route.query).filter(([key]) => {
        return key !== GOOGLE_DRIVE_PICK_QUERY_KEY
      }),
    )

    await router.replace({ path, query, hash: route.hash })

    const draft = takeGoogleDrivePickDraft(
      path,
      user.value ? String(user.value.id) : undefined,
    )
    const pickReturn = readGoogleDrivePickReturn(
      Array.isArray(rawValue) ? rawValue[0] : rawValue,
    )

    if (pickReturn?.kind === 'picked' && draft?.source !== 'library') {
      try {
        await options.importComposerPick(pickReturn.pickId)
      } catch {
        useErrorMessage('Google Drive files could not be copied')
      } finally {
        if (draft) {
          options.restoreDraft(draft)
        }
      }

      return
    }

    if (draft) {
      options.restoreDraft(draft)
    }

    if (!pickReturn || pickReturn.kind === 'canceled') {
      return
    }

    if (pickReturn.kind === 'other-account') {
      useWarningMessage(
        GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_TITLE,
        GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_DESCRIPTION,
      )

      return
    }

    if (pickReturn.kind === 'error') {
      useErrorMessage(
        GOOGLE_DRIVE_PICK_ERROR_TITLE,
        GOOGLE_DRIVE_PICK_ERROR_DESCRIPTION,
      )

      return
    }

    if (await importLibraryPick(pickReturn.pickId)) {
      options.onLibraryImported()
    }
  }

  onMounted(handleReturn)

  return { handleReturn }
}
