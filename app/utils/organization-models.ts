import type { OrganizationModelOption } from '~/types/organization-models'

/** Matches the name or the id. An empty search matches everything. */
export function filterModelOptions(
  options: OrganizationModelOption[],
  search: string,
): OrganizationModelOption[] {
  const term = search.toLowerCase()

  return options.filter(({ key, name }) => {
    return name.toLowerCase().includes(term)
      || key.toLowerCase().includes(term)
  })
}
