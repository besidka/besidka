import type { RequestEvent } from 'nuxt/server'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, eq, inArray } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  isDataArtifactAttachmentPart,
  toArtifactAttachmentPart,
} from '#shared/utils/artifacts'
import type { DataArtifactAttachmentPart } from '#shared/utils/artifacts'
import { ORGANIZATION_FEATURE_OFF_CODE } from '#shared/utils/organization-features'
import * as schema from '~~/server/db/schema'
import {
  FEATURE_UNAVAILABLE_WHY,
  requireFeature,
} from '~~/server/utils/features/guards'
import {
  ARTIFACT_ERROR_CODES,
  decodeArtifactId,
  getArtifactLastVersion,
} from '~~/server/utils/artifacts/store'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { isInSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export const ARTIFACT_ATTACHMENT_ERROR_CODE = 'artifact_attachment_unavailable'

function createAttachmentUnavailableError() {
  return createError({
    message: 'An attached artifact is no longer available',
    status: 400,
    code: ARTIFACT_ATTACHMENT_ERROR_CODE,
    why: 'The artifact was deleted or does not belong to your account',
    fix: 'Remove it from the message and send again',
  })
}

function createAttachmentTakenDownError() {
  return createError({
    message: 'An attached artifact is unavailable',
    status: 451,
    code: ARTIFACT_ERROR_CODES.takenDown,
    why: 'The artifact was disabled after a report',
    fix: 'Remove it from the message and send again',
  })
}

function isFeatureUnavailableError(exception: unknown): boolean {
  const error = exception as { why?: string, code?: string } | null

  return error?.why === FEATURE_UNAVAILABLE_WHY
    || error?.code === ORGANIZATION_FEATURE_OFF_CODE
}

/**
 * Validates the artifacts a user message attaches and rewrites each
 * attachment part from the stored row, so a client can never persist a
 * forged title or kind. A message without attachments is returned as is and
 * costs nothing. Otherwise the caller needs the `artifacts` feature (404
 * `feature_unavailable` like every gated route, so a user without access
 * learns nothing), and every attached artifact must be the sender's own,
 * live and not taken down, at a version it had. A missing or foreign
 * artifact is one and the same 400, so ids cannot be probed. The model always
 * reads the current version, so an attachment of a newer version that was
 * deleted since is stored with the current one.
 *
 * `onUnavailable: 'drop'` is for a message that is already stored (a resend
 * or Regenerate): an attachment that no longer resolves, or all of them once
 * the sender lost access, is left out instead of failing the send.
 */
export async function resolveArtifactAttachmentParts<
  TPart extends { type: string },
>(input: {
  event: Pick<RequestEvent, 'context'>
  db: DbClient
  userId: number
  /** The space of the chat: an artifact of another one is not attached. */
  organizationId: SpaceId
  parts: readonly TPart[]
  logger: LoggerLike
  onUnavailable?: 'throw' | 'drop'
}): Promise<TPart[]> {
  const attachments = input.parts.filter(
    (part): part is TPart & DataArtifactAttachmentPart => {
      return isDataArtifactAttachmentPart(part)
    },
  )

  if (attachments.length === 0) {
    return [...input.parts]
  }

  const isDropping = input.onUnavailable === 'drop'

  try {
    await requireFeature(input.event, 'artifacts', input.organizationId)
  } catch (exception) {
    if (!isDropping || !isFeatureUnavailableError(exception)) {
      throw exception
    }

    return input.parts.filter(part => !isDataArtifactAttachmentPart(part))
  }

  const internalIds = attachments
    .map(attachment => decodeArtifactId(attachment.data.artifactId))
    .filter((id): id is number => id !== null)
  const rows = internalIds.length === 0
    ? []
    : await input.db
      .select({
        id: schema.artifacts.id,
        kind: schema.artifacts.kind,
        title: schema.artifacts.title,
        currentVersion: schema.artifacts.currentVersion,
        lastVersion: schema.artifacts.lastVersion,
        takedownAt: schema.artifacts.takedownAt,
      })
      .from(schema.artifacts)
      .where(and(
        eq(schema.artifacts.userId, input.userId),
        isInSpace(schema.artifacts, input.organizationId),
        inArray(schema.artifacts.id, internalIds),
      ))
  const rowsById = new Map(rows.map((row) => {
    return [row.id, row]
  }))
  const canonicalByPart = new Map<TPart, TPart | null>()

  for (const attachment of attachments) {
    const internalId = decodeArtifactId(attachment.data.artifactId)
    const row = internalId === null ? undefined : rowsById.get(internalId)

    if (
      !row
      || row.currentVersion < 1
      || attachment.data.version > getArtifactLastVersion(row)
    ) {
      if (isDropping) {
        canonicalByPart.set(attachment, null)

        continue
      }

      throw createAttachmentUnavailableError()
    }

    if (row.takedownAt) {
      if (isDropping) {
        canonicalByPart.set(attachment, null)

        continue
      }

      throw createAttachmentTakenDownError()
    }

    canonicalByPart.set(attachment, toArtifactAttachmentPart({
      artifactId: attachment.data.artifactId,
      version: Math.min(attachment.data.version, row.currentVersion),
      kind: row.kind,
      title: row.title,
    }) as unknown as TPart)
  }

  input.logger.set({
    attributes: { artifacts: { attachedArtifacts: attachments.length } },
  })

  return input.parts.flatMap((part) => {
    if (!canonicalByPart.has(part)) {
      return [part]
    }

    const canonical = canonicalByPart.get(part)

    return canonical ? [canonical] : []
  })
}
