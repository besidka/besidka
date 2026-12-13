import { parseError } from 'evlog'

export function useAccountDeletion() {
  const isDeleting = useState<boolean>(
    'account-deletion:is-deleting',
    () => false,
  )

  /**
   * Emails the link that erases the account. Without `confirmed` it asks
   * first in a dialog; the countdown button passes `confirmed`, because
   * its five seconds are the confirmation.
   */
  async function requestAccountDeletion(
    options: { confirmed?: boolean } = {},
  ) {
    if (!options.confirmed && !await confirmAccountDeletion()) {
      return
    }

    isDeleting.value = true

    try {
      await useAuth().requestAccountDeletion()

      useInfoMessage(
        'Check your email',
        'We sent a link to confirm deleting your account.',
      )
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to request account deletion.',
        parsedException.why,
      )
    } finally {
      isDeleting.value = false
    }
  }

  async function confirmAccountDeletion(): Promise<boolean> {
    const result = await useConfirm({
      text: 'Permanently delete your account?',
      subtitle: 'We will email you a confirmation link. Opening it erases your '
        + 'account, chats, projects and files for good — this cannot be undone.',
      alert: true,
      actions: ['Delete account'],
      labelDecline: 'Cancel',
    })

    return !!result
  }

  return {
    isDeleting,
    requestAccountDeletion,
  }
}
