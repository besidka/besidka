import type { ComputedRef } from 'vue'
import { parseError } from 'evlog'

interface CompanySignInRequest {
  /** Left out by somebody who is signed in: their own address counts. */
  email?: string
  callbackURL?: string
}

/**
 * Sends the browser to the identity provider of a company (BES-767). A guest
 * signs in there. Somebody who is signed in connects the company account to
 * this account. The answer comes back to `/api/auth/sso/callback/*`.
 */
export async function startCompanySignIn(
  request: CompanySignInRequest,
): Promise<void> {
  if (isLikelyEmbeddedBrowser()) {
    useErrorMessage(
      'Company sign-in is unavailable here',
      getEmbeddedBrowserInstruction(),
    )

    return
  }

  try {
    const { data, error } = await useAuth().client.$fetch<
      { url: string },
      { code?: string }
    >(
      '/sign-in/sso',
      { method: 'POST', body: request },
    )

    if (!data?.url) {
      const { title, description } = describeCompanySignInError(
        error?.code ?? '',
      )

      useErrorMessage(title, description)

      return
    }

    await navigateTo(data.url, { external: true })
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Company sign-in did not start',
      parsedException.why,
    )
  }
}

/**
 * Whether the sign-in pages offer the account of a company: when everybody
 * has organizations, and to whoever has used it in this browser before that.
 */
export function useCompanySignInOffer(): ComputedRef<boolean> {
  const { features } = useFeatures()
  const { lastLoginMethod } = useAuth()

  return computed<boolean>(() => {
    return features.value?.isCompanySignInOpen === true
      || lastLoginMethod.value === COMPANY_SIGN_IN_METHOD
  })
}
