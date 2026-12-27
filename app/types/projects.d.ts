/** What a colleague saved while the person was editing the instructions. */
export interface ProjectInstructionsConflict {
  instructions: string | null
  version: number
  updatedByName: string | null
}
