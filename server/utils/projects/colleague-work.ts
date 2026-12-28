/**
 * Whether a colleague could have written what this project puts into the chat
 * (BES-818): the project is shared, or it was shared and people with "Can
 * edit" could add files (BES-823), or somebody else saved the instructions
 * last. A connector write then asks each time, see
 * rule 20 of `server/utils/tool-approval/policy.ts`.
 */
export function holdsWorkOfColleagues(
  project: {
    audience: string | null
    filesGivenAt: Date | null
    instructionsUpdatedBy: number | null
  } | null | undefined,
  userId: number,
): boolean {
  if (!project) {
    return false
  }

  return project.audience !== null || project.filesGivenAt !== null || (
    project.instructionsUpdatedBy !== null
    && project.instructionsUpdatedBy !== userId
  )
}
