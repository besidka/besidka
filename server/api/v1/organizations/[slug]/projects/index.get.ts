import type {
  OwnerlessProjectsPayload,
} from '#shared/types/project-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'
import { listOwnerlessProjects } from '~~/server/utils/projects/ownerless'

/**
 * The shared projects whose owner left. Only owners get them, an admin sees
 * an empty list.
 */
export default defineEventHandler(
  async (event): Promise<OwnerlessProjectsPayload> => {
    const { organization, userId } = await requireOrganizationManager(event)

    return {
      projects: organization.role === 'owner'
        ? await listOwnerlessProjects(useDb(), organization.id, userId)
        : [],
    }
  },
)
