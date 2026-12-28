import { parseError } from 'evlog'
import type { ProjectSharing } from '#shared/types/project-sharing.d'
import type {
  ProjectAudience,
  ProjectShareRole,
} from '#shared/utils/project-sharing'

/**
 * Who a project is shared with, and the changes of it (BES-818). Each change
 * answers with the new state, and resolves to true once it is saved.
 */
export function useProjectSharing(projectId: MaybeRefOrGetter<string>) {
  const { handleConsentError } = useLegalConsent()
  const path = computed<`/api/${string}`>(() => {
    return `/api/v1/projects/${toValue(projectId)}/sharing`
  })
  const isPending = shallowRef<boolean>(false)
  const { data, status, refresh } = useLazyFetch<
    ProjectSharing
  >(() => path.value, {
    key: computed(() => `project-sharing:${toValue(projectId)}`),
  })

  async function run(
    change: () => Promise<unknown>,
    failureMessage: string,
  ): Promise<boolean> {
    isPending.value = true

    try {
      await change()

      return true
    } catch (exception) {
      if (await handleConsentError(exception)) {
        return false
      }

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || failureMessage,
        parsedException.why,
      )
      await refresh()

      return false
    } finally {
      isPending.value = false
    }
  }

  function setAudience(
    audience: ProjectAudience | null,
    options: { everyoneRole?: ProjectShareRole, givesFiles?: boolean } = {},
  ) {
    return run(async () => {
      data.value = await $fetch<ProjectSharing>(path.value, {
        method: 'PATCH',
        body: { audience, ...options },
      })
    }, 'The sharing was not changed')
  }

  function addPerson(email: string, role: ProjectShareRole) {
    return run(async () => {
      data.value = await $fetch<ProjectSharing>(`${path.value}/people`, {
        method: 'POST',
        body: { email, role },
      })
    }, 'The person was not added')
  }

  function changeRole(personId: string, role: ProjectShareRole) {
    return run(async () => {
      data.value = await $fetch<ProjectSharing>(
        `${path.value}/people/${personId}`,
        { method: 'PATCH', body: { role } },
      )
    }, 'The role was not changed')
  }

  /** `me` leaves the project, and then there is nothing left to load. */
  function removePerson(personId: string) {
    return run(async () => {
      await $fetch(`${path.value}/people/${personId}`, { method: 'DELETE' })

      if (personId !== 'me') {
        await refresh()
      }
    }, 'The person was not removed')
  }

  function makeOwner(personId: string) {
    return run(async () => {
      data.value = await $fetch<ProjectSharing>(`${path.value}/owner`, {
        method: 'POST',
        body: { personId },
      })
    }, 'The project was not handed over')
  }

  return {
    sharing: data,
    status,
    isPending,
    refresh,
    setAudience,
    addPerson,
    changeRole,
    removePerson,
    makeOwner,
  }
}
