import type {
  ProjectAudience,
  ProjectRole,
  ProjectShareRole,
} from '#shared/utils/project-sharing'

export interface ProjectPerson {
  id: string
  name: string
  email: string
  role: ProjectShareRole
  isYou: boolean
}

export interface ProjectSharing {
  role: ProjectRole
  organizationName: string
  ownerName: string
  /** Null for a project that only its owner can open. */
  audience: ProjectAudience | null
  everyoneRole: ProjectShareRole
  /** The organization or the site admin turned sharing off. */
  isOff: boolean
  /** Files and notes. Sharing gives them to the organization. */
  filesCount: number
  /** The files belong to the organization, which cannot be taken back. */
  hasGivenFiles: boolean
  /** Empty for a person who does not manage the people. */
  people: ProjectPerson[]
}

/** A shared project whose owner left the organization. */
export interface OwnerlessProject {
  id: string
  /** Null unless the person who asks can open the project. */
  name: string | null
  audience: ProjectAudience
  formerOwnerName: string
  /** Who can become the owner: people who can open the project already. */
  candidates: { userId: string, name: string, email: string }[]
}

export interface OwnerlessProjectsPayload {
  projects: OwnerlessProject[]
}
