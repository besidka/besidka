/**
 * Who can open a project of an organization, next to its owner (BES-818).
 * See "Shared projects" in `docs/organizations.md`.
 */
export const PROJECT_AUDIENCES = ['people', 'organization'] as const

export type ProjectAudience = typeof PROJECT_AUDIENCES[number]

/**
 * `use` reads the instructions and chats in the project. `edit` also changes
 * the name and the instructions and manages the people.
 */
export const PROJECT_SHARE_ROLES = ['use', 'edit'] as const

export type ProjectShareRole = typeof PROJECT_SHARE_ROLES[number]

export type ProjectRole = ProjectShareRole | 'owner'

export const PROJECT_ROLE_LABELS: Readonly<Record<ProjectRole, string>> = {
  use: 'Can use',
  edit: 'Can edit',
  owner: 'Owner',
}

export const PROJECT_PEOPLE_LIMIT = 200

/** Sharing would give files to the organization, and nobody confirmed it. */
export const PROJECT_FILES_NOT_CONFIRMED_CODE
  = 'project-files-not-confirmed'

export const PROJECT_INSTRUCTIONS_CHANGED_CODE
  = 'project-instructions-changed'

const ROLE_ORDER: readonly ProjectRole[] = ['use', 'edit', 'owner']

export function hasProjectRole(
  role: ProjectRole,
  needed: ProjectRole,
): boolean {
  return ROLE_ORDER.indexOf(role) >= ROLE_ORDER.indexOf(needed)
}
