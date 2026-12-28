export const ORGANIZATION_STORAGE_GIGABYTE = 1024 * 1024 * 1024

export const DEFAULT_ORGANIZATION_STORAGE_GIGABYTES = 1
export const MAX_ORGANIZATION_STORAGE_GIGABYTES = 100

/**
 * The storage of an organization holds the files of its shared projects
 * (BES-823). The site admin changes the limit in `/admin/organizations`.
 */
export const ORGANIZATION_STORAGE_DEFAULT_BYTES
  = DEFAULT_ORGANIZATION_STORAGE_GIGABYTES * ORGANIZATION_STORAGE_GIGABYTE

export function getOrganizationStorageLimit(
  storageLimitBytes: number | null | undefined,
): number {
  return storageLimitBytes ?? ORGANIZATION_STORAGE_DEFAULT_BYTES
}
