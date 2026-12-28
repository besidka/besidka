import { and, isNull, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

const { artifacts, projectItems } = schema

/**
 * Before artifacts are deleted: a copy of one that the site took down stays
 * closed. The hold of the original goes away together with it.
 */
export function keepTakedownOfItems(db: DbClient, artifactIds: number[]) {
  const ids = JSON.stringify(artifactIds)

  return db.update(projectItems)
    .set({
      takedownAt: new Date(),
      updatedAt: sql`${projectItems.updatedAt}`,
    })
    .where(and(
      isNull(projectItems.takedownAt),
      sql`${projectItems.sourceArtifactId} in (
        select ${artifacts.id} from ${artifacts}
        where ${artifacts.id} in (select value from json_each(${ids}))
          and ${artifacts.takedownAt} is not null
      )`,
    ))
}
