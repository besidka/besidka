import { defineComponent, h } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GOOGLE_DRIVE_PICK_DRAFT_KEY,
  GOOGLE_DRIVE_PICK_DRAFT_TTL_MS,
  GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_DESCRIPTION,
  GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_TITLE,
  clearGoogleDrivePickDraft,
  saveGoogleDrivePickDraft,
  takeGoogleDrivePickDraft,
  useGoogleDrivePickReturn,
} from '../../../app/composables/google-drive-pick-return'
import type { GoogleDrivePickDraft } from '../../../app/composables/google-drive-pick-return'

enableAutoUnmount(afterEach)

const PICK_ID = 'k'.repeat(43)
const NOW = 1_700_000_000_000
const USER_ID = '42'

const mocks = vi.hoisted(() => ({
  user: { value: { id: 42 } as { id: number } | null },
  route: {
    path: '/chats/new',
    query: {} as Record<string, string | string[]>,
    hash: '',
  },
  replace: vi.fn(),
  fetch: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  restoreDraft: vi.fn(),
  importComposerPick: vi.fn(),
  onLibraryImported: vi.fn(),
}))

mockNuxtImport('useRoute', () => () => mocks.route)
mockNuxtImport('useAuth', () => () => ({ user: mocks.user }))
mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useWarningMessage', () => mocks.warning)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useInfoMessage', () => mocks.info)
mockNuxtImport('useSuccessMessage', () => mocks.success)

const ATTACHED_FILE = {
  id: 'file-1',
  storageKey: 'key-1',
  name: 'Notes.pdf',
  size: 1,
  type: 'application/pdf',
}

const Consumer = defineComponent({
  setup() {
    useGoogleDrivePickReturn({
      restoreDraft: mocks.restoreDraft,
      importComposerPick: mocks.importComposerPick,
      onLibraryImported: mocks.onLibraryImported,
    })

    return () => h('div')
  },
})

function draft(
  overrides: Partial<Omit<GoogleDrivePickDraft, 'savedAt'>> = {},
): Omit<GoogleDrivePickDraft, 'savedAt'> {
  return {
    path: '/chats/new',
    userId: USER_ID,
    source: 'composer',
    text: 'Summarize the plan',
    files: [ATTACHED_FILE as never],
    ...overrides,
  }
}

async function mountReturn(query: Record<string, string | string[]>) {
  mocks.route.query = query

  await mountSuspended(Consumer)
  await flushPromises()
}

describe('google-drive-pick-return', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    Object.values(mocks).forEach((mock) => {
      if (typeof mock === 'function') {
        mock.mockReset()
      }
    })
    mocks.route = { path: '/chats/new', query: {}, hash: '' }
    mocks.user.value = { id: 42 }
    vi.spyOn(useRouter(), 'replace').mockImplementation(async (target) => {
      if (typeof target === 'object' && 'hash' in target) {
        mocks.replace(target)
      }
    })
    mocks.importComposerPick.mockResolvedValue(undefined)
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  describe('draft storage', () => {
    it('gives the draft back once, on the same chat path', () => {
      saveGoogleDrivePickDraft(draft(), NOW)

      expect(takeGoogleDrivePickDraft('/chats/new', USER_ID, NOW + 1000))
        .toEqual({ ...draft(), savedAt: NOW })
      expect(takeGoogleDrivePickDraft('/chats/new', USER_ID, NOW + 1000)).toBeNull()
    })

    it('drops a draft of another chat', () => {
      saveGoogleDrivePickDraft(draft(), NOW)

      expect(takeGoogleDrivePickDraft('/chats/other', USER_ID, NOW)).toBeNull()
      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
    })

    it('drops a draft older than fifteen minutes', () => {
      saveGoogleDrivePickDraft(draft(), NOW)

      const later = NOW + GOOGLE_DRIVE_PICK_DRAFT_TTL_MS + 1

      expect(takeGoogleDrivePickDraft('/chats/new', USER_ID, later)).toBeNull()
    })

    it('keeps the draft in session storage, not local storage', () => {
      saveGoogleDrivePickDraft(draft(), NOW)

      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .not.toBeNull()
      expect(window.localStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
    })

    it('drops a draft saved by another user', () => {
      saveGoogleDrivePickDraft(draft(), NOW)

      expect(takeGoogleDrivePickDraft('/chats/new', '7', NOW)).toBeNull()
      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
    })

    it('drops the draft when nobody is signed in', () => {
      saveGoogleDrivePickDraft(draft(), NOW)

      expect(takeGoogleDrivePickDraft('/chats/new', undefined, NOW))
        .toBeNull()
      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
    })

    it('clears the draft and the legacy local storage entry', () => {
      saveGoogleDrivePickDraft(draft(), NOW)
      window.localStorage.setItem(GOOGLE_DRIVE_PICK_DRAFT_KEY, '{}')

      clearGoogleDrivePickDraft()

      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
      expect(window.localStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
    })

    it('drops a corrupt or foreign value', () => {
      window.sessionStorage.setItem(GOOGLE_DRIVE_PICK_DRAFT_KEY, '{not json')

      expect(takeGoogleDrivePickDraft('/chats/new', USER_ID, NOW)).toBeNull()

      window.localStorage.setItem(
        GOOGLE_DRIVE_PICK_DRAFT_KEY,
        JSON.stringify({ ...draft(), source: 'other', savedAt: NOW }),
      )

      expect(takeGoogleDrivePickDraft('/chats/new', USER_ID, NOW)).toBeNull()
    })
  })

  describe('useGoogleDrivePickReturn', () => {
    it('does nothing without the parameter', async () => {
      saveGoogleDrivePickDraft(draft())

      await mountReturn({ other: '1' })

      expect(mocks.replace).not.toHaveBeenCalled()
      expect(mocks.restoreDraft).not.toHaveBeenCalled()
      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .not.toBeNull()
    })

    it('does not restore a draft for a different signed-in user', async () => {
      saveGoogleDrivePickDraft(draft({ userId: '7' }))

      await mountReturn({ 'google-drive-pick': 'canceled' })

      expect(mocks.restoreDraft).not.toHaveBeenCalled()
      expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
        .toBeNull()
    })

    it('removes the pick id from the URL, restores the draft and imports',
      async () => {
        saveGoogleDrivePickDraft(draft())

        await mountReturn({ 'google-drive-pick': PICK_ID, 'project': 'p1' })

        expect(mocks.replace).toHaveBeenCalledWith({
          path: '/chats/new',
          query: { project: 'p1' },
          hash: '',
        })
        expect(mocks.restoreDraft).toHaveBeenCalledWith(
          expect.objectContaining({
            text: 'Summarize the plan',
            files: [ATTACHED_FILE],
          }),
        )
        expect(mocks.importComposerPick).toHaveBeenCalledWith(PICK_ID)
        expect(mocks.replace.mock.invocationCallOrder[0]!)
          .toBeLessThan(mocks.importComposerPick.mock.invocationCallOrder[0]!)
        expect(mocks.importComposerPick.mock.invocationCallOrder[0]!)
          .toBeLessThan(mocks.restoreDraft.mock.invocationCallOrder[0]!)
      })

    it('still restores the draft when the composer import throws',
      async () => {
        saveGoogleDrivePickDraft(draft())
        mocks.importComposerPick.mockRejectedValue(new Error('boom'))

        await mountReturn({ 'google-drive-pick': PICK_ID })

        expect(mocks.restoreDraft).toHaveBeenCalledTimes(1)
        expect(mocks.error)
          .toHaveBeenCalledWith('Google Drive files could not be copied')
      })

    it('imports into the composer even without a saved draft', async () => {
      await mountReturn({ 'google-drive-pick': PICK_ID })

      expect(mocks.restoreDraft).not.toHaveBeenCalled()
      expect(mocks.importComposerPick).toHaveBeenCalledWith(PICK_ID)
    })

    it('restores the draft and shows nothing after a cancel', async () => {
      saveGoogleDrivePickDraft(draft())

      await mountReturn({ 'google-drive-pick': 'canceled' })

      expect(mocks.restoreDraft).toHaveBeenCalledTimes(1)
      expect(mocks.importComposerPick).not.toHaveBeenCalled()
      expect(mocks.warning).not.toHaveBeenCalled()
      expect(mocks.error).not.toHaveBeenCalled()
    })

    it('warns when another Google account picked', async () => {
      await mountReturn({ 'google-drive-pick': 'other-account' })

      expect(mocks.warning).toHaveBeenCalledWith(
        GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_TITLE,
        GOOGLE_DRIVE_PICK_OTHER_ACCOUNT_DESCRIPTION,
      )
      expect(mocks.importComposerPick).not.toHaveBeenCalled()
    })

    it('shows an error after a failed pick', async () => {
      await mountReturn({ 'google-drive-pick': 'error' })

      expect(mocks.error).toHaveBeenCalledTimes(1)
      expect(mocks.importComposerPick).not.toHaveBeenCalled()
    })

    it('ignores a malformed value but still cleans the URL', async () => {
      await mountReturn({ 'google-drive-pick': 'bogus' })

      expect(mocks.replace).toHaveBeenCalledTimes(1)
      expect(mocks.importComposerPick).not.toHaveBeenCalled()
      expect(mocks.error).not.toHaveBeenCalled()
    })

    it('copies a pick from the Drive tab into the library', async () => {
      saveGoogleDrivePickDraft(draft({ source: 'library' }))
      mocks.fetch.mockResolvedValue({
        results: [
          { id: 'a', status: 'imported' },
          { id: 'b', status: 'failed', code: 'too_large', reason: 'Too big' },
        ],
        items: [
          { id: 'a', name: 'A.pdf', mimeType: 'application/pdf' },
          { id: 'b', name: 'B.pdf', mimeType: 'application/pdf' },
        ],
      })

      await mountReturn({ 'google-drive-pick': PICK_ID })

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/google/drive/pick/result',
        { method: 'POST', body: { pickId: PICK_ID } },
      )
      expect(mocks.importComposerPick).not.toHaveBeenCalled()
      expect(mocks.warning).toHaveBeenCalledWith(
        'B.pdf could not be copied',
        'Too big',
      )
      expect(mocks.success).toHaveBeenCalledWith(
        'Copied 1 file from Google Drive',
      )
      expect(mocks.onLibraryImported).toHaveBeenCalledTimes(1)
    })

    it('reports a failed library copy without opening the files',
      async () => {
        saveGoogleDrivePickDraft(draft({ source: 'library' }))
        mocks.fetch.mockRejectedValue(Object.assign(new Error('Expired'), {
          status: 404,
          data: { message: 'This Google Drive pick has expired' },
        }))

        await mountReturn({ 'google-drive-pick': PICK_ID })

        expect(mocks.error).toHaveBeenCalledTimes(1)
        expect(mocks.onLibraryImported).not.toHaveBeenCalled()
      })
  })
})
