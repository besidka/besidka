import {
  assertNotTakenDown,
  createArtifactNotFoundError,
  decodeArtifactId,
  findOwnedArtifact,
} from '~~/server/utils/artifacts/store'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { RequestEvent } from 'nuxt/server'
import { requireFeature } from '~~/server/utils/features/guards'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export interface ArtifactViewerAccess {
  artifactId: string
  artifactInternalId: number
  ownerUserId: number
  viewerUserId: number
  googleDerived: boolean
  /** The space that the artifact belongs to. */
  spaceId: SpaceId
  /** The keys of that space. */
  keyScope: KeyScope
}

export interface ResolveArtifactViewerAccessInput {
  db: DbClient
  viewerUserId: number
  artifactId: string
}

/**
 * Decides whether a signed-in user may reach an artifact's viewer features
 * (saved progress, model calls). Only the owner has them (BES-506): shared
 * artifacts, public links included, are view only, so a link token is never
 * read here. A taken-down artifact answers 451 to the owner, like every other
 * owner route, and every other case (an unknown, forged or foreign id) is the
 * same 404.
 */
export async function resolveArtifactViewerAccess(
  input: ResolveArtifactViewerAccessInput,
): Promise<ArtifactViewerAccess> {
  const internalId = decodeArtifactId(input.artifactId)

  if (internalId === null) {
    throw createArtifactNotFoundError()
  }

  const artifact = await findOwnedArtifact(
    input.db,
    input.viewerUserId,
    internalId,
  )

  if (!artifact) {
    throw createArtifactNotFoundError()
  }

  assertNotTakenDown(artifact)

  return {
    artifactId: input.artifactId,
    artifactInternalId: artifact.id,
    ownerUserId: artifact.userId,
    viewerUserId: input.viewerUserId,
    googleDerived: !!artifact.googleDerivedAt,
    spaceId: artifact.organizationId,
    keyScope: spaceKeyScope(input.viewerUserId, artifact.organizationId, 'artifacts'),
  }
}

/**
 * Asks for the feature in the space that the artifact belongs to, whatever
 * space the page shows. An unknown or a foreign id is a 404.
 */
export async function requireArtifactFeature(
  event: Pick<RequestEvent, 'context'>,
  input: {
    db: DbClient
    userId: number
    artifactId: string
    flag: FeatureKey
  },
): Promise<void> {
  const internalId = decodeArtifactId(input.artifactId)
  const artifact = internalId === null
    ? null
    : await findOwnedArtifact(input.db, input.userId, internalId)

  if (!artifact) {
    throw createArtifactNotFoundError()
  }

  await requireFeature(event, input.flag, artifact.organizationId)
}
