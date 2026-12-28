import type { RequestEvent } from 'nuxt/server'
import type {
  OrganizationRequestContext,
} from '~~/server/utils/organizations/request'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  requireOrganizationOwnerChange,
} from '~~/server/utils/organizations/request'

export interface OwnerlessProjectChange extends OrganizationRequestContext {
  projectId: string
}

/** An owner of the organization with a fresh code. */
export async function openOwnerlessProjectChange(
  event: RequestEvent,
  action: 'project-owner-name' | 'ownerless-project-delete',
): Promise<OwnerlessProjectChange> {
  const context = await requireOrganizationOwnerChange(event)
  const { id = '' } = getDecodedRouterParams(event)

  useRequestLogger(event).set({
    userId: context.userId,
    projectId: id,
    attributes: {
      organization: { organizationId: context.organization.id, action },
    },
  })

  return { ...context, projectId: id }
}
