import { parseError } from 'evlog'
import type { OrganizationDomainItem } from '#shared/types/organization-domains.d'
import type { SentOrganizationInvitation } from '#shared/types/organizations.d'

/**
 * Calls an endpoint of the organization plugin. When the server wants a fresh
 * authenticator code, it asks for one and calls again.
 */
export function postOrganization<Result = unknown>(
  action: string,
  body: Record<string, unknown>,
): Promise<Result> {
  return withAdminStepUp(() => {
    return $fetch<Result>(`/api/auth/organization/${action}`, {
      method: 'POST',
      body,
    })
  })
}

/** The same for a change through Besidka's own organization routes. */
export function changeOrganization<Result = unknown>(
  path: `/api/v1/organizations/${string}`,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: Record<string, unknown>,
): Promise<Result> {
  return withAdminStepUp(() => $fetch<Result>(path, { method, body }))
}

/** One change at a time, with its error shown to the user. */
export function useOrganizationChange() {
  const isPending = shallowRef<boolean>(false)

  /** Resolves to true once the change is saved. */
  async function run(
    change: () => Promise<unknown>,
    failureMessage: string,
  ): Promise<boolean> {
    isPending.value = true

    try {
      await change()

      return true
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || failureMessage,
        parsedException.why,
        isGuidePath(parsedException.link)
          ? { to: parsedException.link, text: 'Read the guide' }
          : undefined,
      )

      return false
    } finally {
      isPending.value = false
    }
  }

  return { isPending, run }
}

/**
 * The invitation is saved even when its email did not go out, and then its
 * sender has to pass the link on.
 */
export function announceInvitation(
  invitation: SentOrganizationInvitation | null,
): void {
  if (!invitation) {
    return
  }

  if (invitation.isEmailSent) {
    useSuccessMessage(`The invitation is on its way to ${invitation.email}`)

    return
  }

  useWarningMessage(
    'The invitation is saved, but the email was not sent',
    'Copy its link below and send it yourself, or try again later.',
  )
}

/** A record that is not there yet is an answer, not an error. */
export function announceDomainCheck(
  domain: OrganizationDomainItem | null,
): void {
  if (!domain) {
    return
  }

  if (domain.state === 'verified') {
    useSuccessMessage(`${domain.domain} is verified`)

    return
  }

  useWarningMessage(
    `We did not find the record of ${domain.domain}`,
    'Check its name and value. A new record can take up to an hour to appear.',
  )
}

export function uploadOrganizationLogo(
  slug: string,
  file: File,
): Promise<unknown> {
  return withAdminStepUp(() => {
    return $fetch(`/api/v1/organizations/${slug}/logo`, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': file.type },
    })
  })
}

/**
 * Where a person goes after an organization is gone for them. Without the
 * feature and without another organization, the list page is a 404. The page
 * loads again when it worked in that organization, so none of its chats stay.
 */
export function useOrganizationExit(): (id: string) => Promise<void> {
  const { refreshFeatures } = useFeatures()
  const { spaceId } = useSpace()
  const hasOrganizations = useHasOrganizations()

  return async (id) => {
    const isCurrentSpace = spaceId.value === id

    if (isCurrentSpace) {
      spaceId.value = null
    }

    await refreshFeatures()

    const path = hasOrganizations.value
      ? '/profile/organizations'
      : '/chats/new'

    if (isCurrentSpace) {
      reloadNuxtApp({ path, force: true })

      return
    }

    await navigateTo(path)
  }
}
