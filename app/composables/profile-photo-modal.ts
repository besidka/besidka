import { parseError } from 'evlog'

/**
 * Opens the profile photo dialog from anywhere on the profile pages: the
 * pencil button on the avatar and the Storage page's "Profile photo" row.
 */
export function useProfilePhotoModal() {
  const isOpen = useState<boolean>('profile-photo-modal:open', () => false)

  function open() {
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  return {
    isOpen,
    open,
    close,
  }
}

/**
 * Deletes the profile photo, then refreshes the session and the Storage
 * page. The caller confirms first (the countdown button).
 */
export function useProfilePhotoDeletion() {
  const isDeleting = useState<boolean>(
    'profile-photo-deletion:pending',
    () => false,
  )
  const auth = useAuth()

  async function deletePhoto(): Promise<boolean> {
    isDeleting.value = true

    try {
      await $fetch('/api/v1/profiles/avatar', { method: 'DELETE' })
      await auth.fetchSession({ disableCookieCache: true })
      await refreshNuxtData('profile-storage')
      useSuccessMessage('Profile photo deleted')

      return true
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'The photo could not be deleted.',
        parsedException.why,
      )

      return false
    } finally {
      isDeleting.value = false
    }
  }

  return {
    isDeleting,
    deletePhoto,
  }
}
