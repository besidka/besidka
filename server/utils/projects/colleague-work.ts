/**
 * Whether a colleague could have written what this project puts into the chat
 * (BES-818): the project is shared, or somebody else saved the instructions
 * last before the sharing stopped. A connector write then asks each time, see
 * rule 20 of `server/utils/tool-approval/policy.ts`.
 */
export function holdsWorkOfColleagues(
  project: {
    audience: string | null
    instructionsUpdatedBy: number | null
  } | null | undefined,
  userId: number,
): boolean {
  if (!project) {
    return false
  }

  return project.audience !== null || (
    project.instructionsUpdatedBy !== null
    && project.instructionsUpdatedBy !== userId
  )
}
