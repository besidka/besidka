import {
  assertNotTakenDown,
  createArtifactNotFoundError,
  decodeArtifactId,
  findOwnedArtifact,
} from '~~/server/utils/artifacts/store'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'

type DbClient = ReturnType<typeof useDb>

export interface ArtifactViewerAccess {
  artifactId: string
  artifactInternalId: number
  ownerUserId: number
  viewerUserId: number
  googleDerived: boolean
  /** The keys of the space that the artifact belongs to. */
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
    keyScope: spaceKeyScope(input.viewerUserId, artifact.organizationId),
  }
}
