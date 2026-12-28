import type {
  OrganizationTelemetryCheckResult,
  OrganizationTelemetryPayload,
} from '#shared/types/organization-telemetry.d'

export type OrganizationTelemetryEditor
  = ReturnType<typeof useOrganizationTelemetry>

/** Where an organization sends its telemetry (BES-849), for its admins. */
export function useOrganizationTelemetry(slug: string) {
  const path: `/api/${string}` = `/api/v1/organizations/${slug}/telemetry`
  const { isPending, run } = useOrganizationChange()
  const { data, status, refresh } = useLazyFetch<OrganizationTelemetryPayload>(
    () => path,
    { key: `organization-telemetry:${slug}` },
  )

  async function save(
    body: { endpoint: string, headers: string },
  ): Promise<boolean> {
    const isSaved = await run(() => {
      return withAdminStepUp(() => $fetch(path, { method: 'PUT', body }))
    }, 'The address was not saved')

    if (isSaved) {
      await refresh()
    }

    return isSaved
  }

  async function deleteTelemetry(): Promise<boolean> {
    const isDeleted = await run(() => {
      return withAdminStepUp(() => $fetch(path, { method: 'DELETE' }))
    }, 'The address was not deleted')

    await refresh()

    return isDeleted
  }

  /** Null when the check itself did not work. */
  async function check(): Promise<OrganizationTelemetryCheckResult | null> {
    let result: OrganizationTelemetryCheckResult | null = null

    await run(async () => {
      result = await $fetch<OrganizationTelemetryCheckResult>(
        `${path}/check`,
        { method: 'POST' },
      )
    }, 'The check did not work')
    await refresh()

    return result
  }

  return { data, status, refresh, isPending, save, deleteTelemetry, check }
}
