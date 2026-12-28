import type { SQL } from 'drizzle-orm'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { sql } from 'drizzle-orm'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import {
  getEffectiveUserFilePolicy,
  getUserStorageUsageBytes,
} from '~~/server/utils/files/file-governance'
import { countUserKnowledgeItems } from '~~/server/utils/knowledge/items'
import { isPersonalKnowledgeItemSql } from '~~/server/utils/knowledge/quota'
import {
  createOrganizationStorageFullError,
  loadOrganizationStorage,
  organizationItemsCountSql,
  organizationStorageUsedBytesSql,
} from '~~/server/utils/organizations/storage'
import { createStorageFullError } from '~~/server/utils/storage/errors'
import { userStorageUsedBytesSql } from '~~/server/utils/storage/usage'

/**
 * Whose storage and number of items the files of a project count toward: the
 * person who owns the project, or the organization once its files were given
 * to it (BES-823).
 */
export interface KnowledgePayer {
  userId: number
  organizationId: SpaceId
  isGiven: boolean
}

export interface KnowledgeAllowance {
  usedBytes: number
  totalBytes: number
  items: number
  maxItems: number
}

function payingOrganization(payer: KnowledgePayer): number | null {
  return payer.isGiven ? payer.organizationId : null
}

export function knowledgeUsedBytesSql(payer: KnowledgePayer): SQL<number> {
  const organizationId = payingOrganization(payer)

  return organizationId === null
    ? userStorageUsedBytesSql(payer.userId)
    : organizationStorageUsedBytesSql(organizationId)
}

export function knowledgeItemsCountSql(payer: KnowledgePayer): SQL<number> {
  const organizationId = payingOrganization(payer)

  return organizationId === null
    ? sql<number>`(
      select count(*) from project_knowledge_items as counted
      where counted.user_id = ${payer.userId}
        and ${isPersonalKnowledgeItemSql(sql`counted.project_id`)}
    )`
    : organizationItemsCountSql(organizationId)
}

export function maxKnowledgeItems(payer: KnowledgePayer): number {
  return payingOrganization(payer) === null
    ? KNOWLEDGE_LIMITS.maxItemsPerUser
    : KNOWLEDGE_LIMITS.maxItemsPerOrganization
}

export async function loadKnowledgeAllowance(
  payer: KnowledgePayer,
): Promise<KnowledgeAllowance> {
  const organizationId = payingOrganization(payer)
  const maxItems = maxKnowledgeItems(payer)

  if (organizationId !== null) {
    return {
      ...await loadOrganizationStorage(useDb(), organizationId),
      maxItems,
    }
  }

  const [items, policy, usedBytes] = await Promise.all([
    countUserKnowledgeItems(payer.userId),
    getEffectiveUserFilePolicy(payer.userId),
    getUserStorageUsageBytes(payer.userId),
  ])

  return { items, maxItems, usedBytes, totalBytes: policy.maxStorageBytes }
}

export function createKnowledgeStorageFullError(
  payer: KnowledgePayer,
  allowance: Pick<KnowledgeAllowance, 'usedBytes' | 'totalBytes'>,
) {
  return payingOrganization(payer) === null
    ? createStorageFullError(allowance)
    : createOrganizationStorageFullError(allowance)
}
