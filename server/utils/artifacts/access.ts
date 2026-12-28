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
import {
  decodeProjectItemId,
  toItemStorageId,
} from '~~/server/utils/space-shares/project-item-id'
import {
  findOpenProjectItem,
} from '~~/server/utils/space-shares/project-items'
import { findSharedArtifact } from '~~/server/utils/space-shares/reader'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export interface ArtifactViewerAccess {
  artifactId: string
  artifactInternalId: number
  /** Null for an artifact that belongs to a project. */
  ownerUserId: number | null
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
  /** The address of a share inside an organization that shows it. */
  shareSlug?: string
}

/**
 * An artifact of a project, or one that a colleague shows (BES-826). The
 * saved progress and the limits are the viewer's own, and the keys are those
 * of the organization.
 */
async function findColleagueAccess(
  input: ResolveArtifactViewerAccessInput,
): Promise<ArtifactViewerAccess | null> {
  const { db, viewerUserId, artifactId, shareSlug } = input
  const itemId = decodeProjectItemId(artifactId)

  if (itemId !== null) {
    const opened = await findOpenProjectItem(db, viewerUserId, artifactId)

    return opened?.item.kind === 'artifact'
      ? {
        artifactId,
        artifactInternalId: toItemStorageId(itemId),
        ownerUserId: null,
        viewerUserId,
        googleDerived: false,
        spaceId: opened.item.organizationId,
        keyScope: spaceKeyScope(
          viewerUserId,
          opened.item.organizationId,
          'artifacts',
        ),
      }
      : null
  }

  const shared = shareSlug
    ? await findSharedArtifact(db, viewerUserId, {
      slug: shareSlug,
      artifactId,
    })
    : null

  return shared && !shared.isTakenDown
    ? {
      artifactId,
      artifactInternalId: shared.artifactId,
      ownerUserId: shared.authorId,
      viewerUserId,
      googleDerived: shared.googleDerived,
      spaceId: shared.organizationId,
      keyScope: spaceKeyScope(
        viewerUserId,
        shared.organizationId,
        'artifacts',
      ),
    }
    : null
}

/**
 * Decides whether a signed-in user may reach an artifact's viewer features
 * (saved progress, model calls). The owner has them, and so has a member who
 * can open the artifact inside their organization now (BES-826). Everybody
 * else has a view only (BES-506), public links included, so a link token is
 * never read here. A taken-down artifact answers 451 to the owner, like every
 * other owner route, and every other case (an unknown, forged or foreign id)
 * is the same 404.
 */
export async function resolveArtifactViewerAccess(
  input: ResolveArtifactViewerAccessInput,
): Promise<ArtifactViewerAccess> {
  const internalId = decodeArtifactId(input.artifactId)
  const artifact = internalId === null
    ? null
    : await findOwnedArtifact(input.db, input.viewerUserId, internalId)

  if (!artifact) {
    const access = await findColleagueAccess(input)

    if (!access) {
      throw createArtifactNotFoundError()
    }

    return access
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
