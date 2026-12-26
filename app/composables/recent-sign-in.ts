import { parseError } from 'evlog'
import { appendNextToPath } from '#shared/utils/auth-redirect'
import {
  RECENT_SIGN_IN_REQUIRED,
  RECENT_SIGN_IN_WINDOW_MINUTES,
  isRecentSignIn,
} from '#shared/utils/recent-sign-in'

let isPromptOpen = false

/**
 * The new sign-in that the own Google client asks for (BES-509). The server
 * decides, with `RECENT_SIGN_IN_REQUIRED`; here the user gets a dialog that
 * signs them out and brings them back to `returnPath` afterwards.
 */
export function useRecentSignIn() {
  const $auth = useAuth()

  function hasRecentSignIn(): boolean {
    return isRecentSignIn($auth.session.value?.createdAt, Date.now())
  }

  async function signInAgain(returnPath: string) {
    await $auth.signOut({
      redirectTo: appendNextToPath('/signin', returnPath),
    })
  }

  async function openPrompt(returnPath: string, clearsForm: boolean) {
    isPromptOpen = true

    try {
      const confirmation = await useConfirm({
        text: 'Sign in again to continue',
        subtitle: 'This step can open your mail and files, so it needs a '
          + `sign-in from the last ${RECENT_SIGN_IN_WINDOW_MINUTES} minutes. `
          + 'You will be signed out and come back here after you sign in. '
          + (clearsForm
            ? 'This form will be cleared, so fill it in again.'
            : 'Then repeat the step.'),
        actions: ['Sign in again'],
        labelDecline: 'Cancel',
      })

      if (confirmation) {
        await signInAgain(returnPath)
      }
    } finally {
      isPromptOpen = false
    }
  }

  /**
   * Opens the dialog when the server refused a step for an old sign-in, and
   * says whether it did. It does not wait for the answer, so several refused
   * saves in a row open one dialog. `clearsForm` adds that typed values are
   * lost.
   */
  function promptOnRefusal(
    exception: unknown,
    returnPath: string,
    { clearsForm = false }: { clearsForm?: boolean } = {},
  ): boolean {
    if (parseError(exception).code !== RECENT_SIGN_IN_REQUIRED) {
      return false
    }

    if (!isPromptOpen) {
      void openPrompt(returnPath, clearsForm)
    }

    return true
  }

  return { hasRecentSignIn, signInAgain, promptOnRefusal }
}
