import { withDerivedKeys } from '#shared/utils/office-files'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { eq, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { createAuthSecondaryStorage } from '~~/server/utils/auth-secondary-storage'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import { invalidateFileCache } from '~~/server/utils/files/convert-files-for-ai'
import { resolveServerLogger } from '~~/server/utils/files/logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { buildSearchOwnerTag } from '~~/server/utils/search/query'
import { purgeProjectKnowledge } from '~~/server/utils/knowledge/purge'
import { buildOAuthGrantDeletes } from '~~/server/utils/account/revoke-user-oauth-grants'
import { purgeUserFeatureAccess } from '~~/server/utils/account/purge-feature-access'
import { purgeUserGoogleConnections } from '~~/server/utils/account/purge-google-connections'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { purgeUserArtifacts } from '~~/server/utils/artifacts/store'
import { purgeUserDocuments } from '~~/server/utils/documents/cleanup'
import { purgeUserSkills } from '~~/server/utils/skills/cleanup'
import { purgeUserConnectors } from '~~/server/utils/connectors/cleanup'
import { revokeAllUserConnectorTokens } from '~~/server/utils/connectors/revoke'
import { purgeUserToolApprovals } from '~~/server/utils/tool-approval/cleanup'
import { deleteAutoWebSearchFeedbackForUser } from '~~/server/utils/chats/auto-web-search-feedback'
import { deleteVoiceCallsForUser } from '~~/server/utils/voice-chat/calls'
import { purgeUserFeedback } from '~~/server/utils/feedback/cleanup'
import { purgeUserOrganizations } from '~~/server/utils/organizations/cleanup'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import { purgeUserLegalNoticeData } from '~~/server/utils/legal/purge'
import {
  handOverProjectsOfDeletedUser,
} from '~~/server/utils/projects/ownerless'
import { cancelResearchRuns } from '~~/server/utils/research/cancel'
import {
  forgetPersonInProjectItems,
} from '~~/server/utils/space-shares/cleanup'
import { invalidateUsageStatsCache } from '~~/server/utils/usage/usage-stats'

const r2BatchDeleteLimit = 1000

// The `dataKey` prefix of the Better Auth `secondaryStorage` in
// `server/utils/auth.ts`. It stores a session under its token and the
// per-user token list under `active-sessions-${userId}`. Keep in sync.
const authSecondaryStoragePrefix = 'auth'

export interface PurgeUserDataInput {
  userId: number
  logger?: LoggerLike
}

export interface PurgeUserDataResult {
  memoryEntriesDeleted: number
  memoryBackfillJobsDeleted: number
  filesFound: number
  storageKeysDeleted: number
  storageBatches: number
  knowledgeObjectsDeleted: number
  artifactsDeleted: number
  artifactsHeld: number
  artifactObjectsDeleted: number
  artifactViewerStorageDeleted: number
  documentsDeleted: number
  documentObjectsDeleted: number
  skillsDeleted: number
  skillVersionsDeleted: number
  skillFilesDeleted: number
  skillChatSettingsDeleted: number
  projectSkillsDeleted: number
  skillObjectsDeleted: number
  skillStagingObjectsDeleted: number
  connectorsDeleted: number
  connectorCredentialsDeleted: number
  connectorToolSettingsDeleted: number
  connectorChatSettingsDeleted: number
  connectorToolCallsDeleted: number
  besidkaToolPermissionsDeleted: number
  besidkaChatSettingsDeleted: number
  toolApprovalClaimsDeleted: number
  googleConnectionsDeleted: number
  organizationsDeleted: number
  organizationMembershipsDeleted: number
  organizationInvitationsDeleted: number
  fileCacheKeysInvalidated: number
  imageGenerationLocksDeleted: number
  verificationsDeleted: number
  featureGrantsDeleted: number
  featureOptInsDeleted: number
  userRolesDeleted: number
  featureAuditRowsAnonymised: number
  legalNoticeOptOutsDeleted: number
  sessionKeysDeleted: number
}

/**
 * Removes every trace of a user that deleting the `users` row cannot reach.
 *
 * The D1 cascade takes care of the user's own tables, but six classes of
 * data survive it and must be handled here. The user's `memory_entries` rows
 * are also deleted explicitly, together with the user's
 * `memory_backfill_jobs`, ahead of the R2 and KV work that may abort, as a
 * safeguard next to their cascade foreign keys. What the person added to the
 * memory of a shared project stays there without their name, see
 * `handOverProjectsOfDeletedUser`:
 *   - R2 objects behind `files.storageKey` (a D1 cascade never touches R2),
 *   - R2 project-knowledge objects under `knowledge/u<userId>/` (extracted
 *     text and packs, which no D1 row references by key),
 *   - artifacts: the `artifacts`, `artifact_versions`, `artifact_shares` and
 *     `artifact_storage` rows (no FK to `users`) and their R2 objects under
 *     `artifacts/<userId>/`, plus the user's own viewer storage on other
 *     artifacts; artifacts under a legal hold and every `artifact_reports`
 *     row stay until their retention ends,
 *   - documents: the `documents` rows (no FK to `users`) and every spec
 *     object under `documents/<userId>/`,
 *   - skills: the `skills`, `skill_versions`, `skill_files`,
 *     `skill_chat_settings` and `project_skills` rows (no FK to `users`) and
 *     every object under `user-skills/u<userId>/` and
 *     `skills-staging/u<userId>/`,
 *   - connectors: the `connectors`, `connector_credentials`,
 *     `connector_tool_settings`, `connector_chat_settings` and
 *     `connector_tool_calls` rows (no FK to `users`; the audit rows go with
 *     the account, not with the connector), after a best-effort RFC 7009
 *     revocation of every connector token under a short deadline,
 *   - tool approvals: the `besidka_tool_permissions`, `besidka_chat_settings`
 *     and `tool_approval_claims` rows (no FK to `users`), and the approval
 *     records in KV that the per-chat indexes of the user's 200 most
 *     recently updated chats list; any other approval key expires within
 *     24 hours,
 *   - Google connections: the `google_connections` rows (no FK to `users`),
 *     after a best-effort revocation of every stored grant at Google under
 *     a ten-second deadline,
 *   - organizations: the memberships, the organizations without another
 *     member with their API keys, and the invitations that the user sent or
 *     received (no FK to `users`); the key history of the others stays
 *     without the user's id, and voice calls and research that run on an
 *     organization's keys are ended,
 *   - shared projects of an organization: they get a new owner before the
 *     cascade reaches them, and the shares of the user are deleted
 *     (`project_members` and `project_states`, no FK to `users`),
 *   - custom research: active runs are canceled, and the page extracts that
 *     they keep under `research/<jobId>/` in R2 are deleted; the job rows go
 *     with their chats,
 *   - KV cache entries holding file bytes, storage quota and the usage
 *     stats of every period (`usage-stats-v3:<userId>:<period>`),
 *   - KV session records: `getSession` answers from `secondaryStorage` before
 *     it ever reads D1, so a surviving KV entry keeps a deleted account
 *     authenticated until its TTL expires,
 *   - rows carrying a `userId` with no foreign key to `users`
 *     (`image_generation_locks`, `verifications` whose `value` is the id,
 *     `legal_notice_email_optouts`, and the feature access tables
 *     `feature_grants`, `feature_opt_ins`, `user_roles`;
 *     `feature_audit_log` rows are anonymized instead, and the user's id as
 *     the approving admin on legal notice and consent version approvals is
 *     nulled),
 *   - `message_search` FTS5 rows: a standalone virtual table with no FK to
 *     `messages`, scoped only by an `owner` tag column, so a deleted user's
 *     indexed message text would otherwise sit until the hourly GC sweep
 *     notices the underlying message row is gone.
 *
 * The feature access purge runs last, right before the `users` row goes:
 * if an earlier step aborts, the user keeps their opt-outs and objections.
 *
 * MUST run before the `users` row is deleted: once the cascade removes the
 * `files` rows, the R2 storage keys are gone and the objects are orphaned
 * forever. R2 and KV-session failures are rethrown so the deletion aborts
 * and stays retryable rather than silently leaving blobs/sessions behind.
 * The `message_search` delete is best-effort and never throws: the same
 * rows become orphans once the cascade removes their `messages` rows
 * regardless, so a failure here only delays cleanup to the next sweep
 * rather than losing any correctness guarantee.
 */
export async function purgeUserData(
  input: PurgeUserDataInput,
): Promise<PurgeUserDataResult> {
  const { userId } = input
  const logger = resolveServerLogger(input.logger)
  const db = useDb()

  // First, because it is the only step that can refuse the deletion.
  let organizationPurge: Awaited<ReturnType<typeof purgeUserOrganizations>>

  try {
    await endOrganizationAccess(db, { userId }, logger)
    organizationPurge = await purgeUserOrganizations(db, userId)
    await handOverProjectsOfDeletedUser(db, userId)
    await forgetPersonInProjectItems(db, userId)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'organizations-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  await cancelResearchRuns(db, { userId }, logger)

  const memoryEntries = await db
    .delete(schema.memoryEntries)
    .where(eq(schema.memoryEntries.userId, userId))
    .returning({
      id: schema.memoryEntries.id,
    })
  const memoryBackfillJobs = await db
    .delete(schema.memoryBackfillJobs)
    .where(eq(schema.memoryBackfillJobs.userId, userId))
    .returning({
      id: schema.memoryBackfillJobs.id,
    })
  const files = await db.query.files.findMany({
    where: { userId },
    columns: {
      storageKey: true,
    },
  })
  const storageKeys = files.map((file) => {
    return file.storageKey
  })
  const objectKeys = withDerivedKeys(storageKeys)

  let storageBatches = 0

  if (objectKeys.length > 0) {
    const storage = useFileStorage()

    for (
      let index = 0;
      index < objectKeys.length;
      index += r2BatchDeleteLimit
    ) {
      const batch = objectKeys.slice(index, index + r2BatchDeleteLimit)

      try {
        await storage.delete(batch)
      } catch (exception) {
        logger.set({
          accountPurge: {
            phase: 'r2-delete',
            userId,
            batchSize: batch.length,
            completedBatches: storageBatches,
          },
          attributes: {
            accountPurge: {
              error: exceptionMessage(exception),
            },
          },
        })

        throw exception
      }

      storageBatches++
    }
  }

  let knowledgePurge: Awaited<ReturnType<typeof purgeProjectKnowledge>>

  try {
    knowledgePurge = await purgeProjectKnowledge(userId)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'knowledge-r2-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  let artifactPurge: Awaited<ReturnType<typeof purgeUserArtifacts>>

  try {
    artifactPurge = await purgeUserArtifacts({
      db,
      storage: useArtifactBlobStore(),
      userId,
      logger,
    })
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'artifacts-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  let documentPurge: Awaited<ReturnType<typeof purgeUserDocuments>>

  try {
    documentPurge = await purgeUserDocuments(db, userId, logger)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'documents-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  let skillPurge: Awaited<ReturnType<typeof purgeUserSkills>>

  try {
    skillPurge = await purgeUserSkills(db, userId, logger)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'skills-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  await revokeAllUserConnectorTokens(db, userId, logger)

  let connectorPurge: Awaited<ReturnType<typeof purgeUserConnectors>>

  try {
    connectorPurge = await purgeUserConnectors(db, userId, logger)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'connectors-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  try {
    await deleteAutoWebSearchFeedbackForUser(db, userId)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'auto-web-search-feedback-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  try {
    await deleteVoiceCallsForUser(db, userId)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'voice-calls-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  try {
    await purgeUserFeedback(db, userId)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'feedback-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  let toolApprovalPurge: Awaited<ReturnType<typeof purgeUserToolApprovals>>

  try {
    toolApprovalPurge = await purgeUserToolApprovals(db, userId, logger)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'tool-approvals-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  let googleConnectionPurge: Awaited<
    ReturnType<typeof purgeUserGoogleConnections>
  >

  try {
    googleConnectionPurge = await purgeUserGoogleConnections(userId, db, {
      logger,
    })
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'google-connections-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  for (const storageKey of storageKeys) {
    await invalidateFileCache(storageKey, logger)
  }

  await invalidateStorageCache(userId, logger)
  await invalidateUsageStatsCache(useKV(), userId, logger)

  const imageGenerationLocks = await db
    .delete(schema.imageGenerationLocks)
    .where(eq(schema.imageGenerationLocks.userId, userId))
    .returning({
      userId: schema.imageGenerationLocks.userId,
    })

  const verifications = await db
    .delete(schema.verifications)
    .where(eq(schema.verifications.value, String(userId)))
    .returning({
      id: schema.verifications.id,
    })

  const messageSearchOwnerTag = buildSearchOwnerTag(userId)

  try {
    await db.run(sql`
      delete from message_search where owner = ${messageSearchOwnerTag}
    `)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'message-search-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  const sessions = await db.query.sessions.findMany({
    where: { userId },
    columns: {
      token: true,
    },
  })
  const kv = useKV()
  const authStorage = createAuthSecondaryStorage(
    kv,
    authSecondaryStoragePrefix,
  )
  const sessionStorageKeys = sessions.map((session) => {
    return session.token
  })

  sessionStorageKeys.push(`active-sessions-${userId}`)

  for (const sessionStorageKey of sessionStorageKeys) {
    try {
      await authStorage.delete(sessionStorageKey)
    } catch (exception) {
      logger.set({
        accountPurge: {
          phase: 'kv-session-delete',
          userId,
        },
        attributes: {
          accountPurge: {
            error: exceptionMessage(exception),
          },
        },
      })

      throw exception
    }
  }

  let legalNoticeData: Awaited<ReturnType<typeof purgeUserLegalNoticeData>>

  try {
    legalNoticeData = await purgeUserLegalNoticeData(userId, db)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'legal-notice-purge',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  let featureAccess: Awaited<ReturnType<typeof purgeUserFeatureAccess>>

  try {
    featureAccess = await purgeUserFeatureAccess(userId, db)
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'feature-access-purge',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  const result: PurgeUserDataResult = {
    memoryEntriesDeleted: memoryEntries.length,
    memoryBackfillJobsDeleted: memoryBackfillJobs.length,
    filesFound: files.length,
    storageKeysDeleted: storageKeys.length,
    storageBatches,
    knowledgeObjectsDeleted: knowledgePurge.objectsDeleted,
    ...artifactPurge,
    ...documentPurge,
    ...skillPurge,
    ...connectorPurge,
    ...toolApprovalPurge,
    ...googleConnectionPurge,
    ...organizationPurge,
    fileCacheKeysInvalidated: storageKeys.length,
    imageGenerationLocksDeleted: imageGenerationLocks.length,
    verificationsDeleted: verifications.length,
    ...featureAccess,
    ...legalNoticeData,
    sessionKeysDeleted: sessionStorageKeys.length,
  }

  const {
    memoryEntriesDeleted,
    memoryBackfillJobsDeleted,
    knowledgeObjectsDeleted,
    artifactsDeleted,
    artifactsHeld,
    artifactObjectsDeleted,
    artifactViewerStorageDeleted,
    documentsDeleted,
    documentObjectsDeleted,
    skillsDeleted,
    skillVersionsDeleted,
    skillFilesDeleted,
    skillChatSettingsDeleted,
    projectSkillsDeleted,
    skillObjectsDeleted,
    skillStagingObjectsDeleted,
    connectorsDeleted,
    connectorCredentialsDeleted,
    connectorToolSettingsDeleted,
    connectorChatSettingsDeleted,
    connectorToolCallsDeleted,
    besidkaToolPermissionsDeleted,
    besidkaChatSettingsDeleted,
    toolApprovalClaimsDeleted,
    googleConnectionsDeleted,
    organizationsDeleted,
    organizationMembershipsDeleted,
    organizationInvitationsDeleted,
    featureGrantsDeleted,
    featureOptInsDeleted,
    userRolesDeleted,
    featureAuditRowsAnonymised,
    legalNoticeOptOutsDeleted,
    ...existingResult
  } = result

  logger.set({
    accountPurge: {
      phase: 'completed',
      userId,
      ...existingResult,
    },
    attributes: {
      accountPurge: {
        memoryEntriesDeleted,
        memoryBackfillJobsDeleted,
        knowledgeObjectsDeleted,
        artifactsDeleted,
        artifactsHeld,
        artifactObjectsDeleted,
        artifactViewerStorageDeleted,
        documentsDeleted,
        documentObjectsDeleted,
        skillsDeleted,
        skillVersionsDeleted,
        skillFilesDeleted,
        skillChatSettingsDeleted,
        projectSkillsDeleted,
        skillObjectsDeleted,
        skillStagingObjectsDeleted,
        connectorsDeleted,
        connectorCredentialsDeleted,
        connectorToolSettingsDeleted,
        connectorChatSettingsDeleted,
        connectorToolCallsDeleted,
        besidkaToolPermissionsDeleted,
        besidkaChatSettingsDeleted,
        toolApprovalClaimsDeleted,
        googleConnectionsDeleted,
        organizationsDeleted,
        organizationMembershipsDeleted,
        organizationInvitationsDeleted,
        featureGrantsDeleted,
        featureOptInsDeleted,
        userRolesDeleted,
        featureAuditRowsAnonymised,
        legalNoticeOptOutsDeleted,
      },
    },
  })

  return result
}

export interface PurgeUserOAuthDataInput {
  userId: number
  logger?: LoggerLike
}

/**
 * Deletes every OAuth authorization-server row tied to a user, in one D1
 * batch, ahead of the `users` row delete. None of these tables cascade from
 * `users`, so a surviving row would block the delete on its foreign key.
 * Rows of clients the user owns are removed for every user of that client,
 * because tokens and consents reference `oauth_clients.client_id` without a
 * cascade. Order follows the foreign keys: access tokens reference refresh
 * tokens, and all three grant tables reference the client.
 */
export async function purgeUserOAuthData(
  input: PurgeUserOAuthDataInput,
): Promise<void> {
  const { userId } = input
  const logger = resolveServerLogger(input.logger)
  const db = useDb()
  const deletes = buildOAuthGrantDeletes(db, userId, {
    includeOwnedClients: true,
  })

  try {
    await db.batch([
      deletes.accessTokens,
      deletes.refreshTokens,
      deletes.consents,
      db.delete(schema.oauthClients)
        .where(eq(schema.oauthClients.userId, userId)),
    ])
  } catch (exception) {
    logger.set({
      accountPurge: {
        phase: 'oauth-delete',
        userId,
      },
      attributes: {
        accountPurge: {
          error: exceptionMessage(exception),
        },
      },
    })

    throw exception
  }

  logger.set({
    attributes: {
      accountPurge: {
        oauthGrantsDeleted: true,
      },
    },
  })
}
