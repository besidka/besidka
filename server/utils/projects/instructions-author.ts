import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

export interface InstructionsAuthor {
  id: number
  name: string
}

/** Who saved the instructions last. Null when nobody knows. */
export async function loadInstructionsAuthor(
  db: Pick<DbClient, 'select'>,
  project: { instructionsUpdatedBy: number | null },
): Promise<InstructionsAuthor | null> {
  if (!project.instructionsUpdatedBy) {
    return null
  }

  const [author] = await db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.users)
    .where(eq(schema.users.id, project.instructionsUpdatedBy))
    .limit(1)

  return author ?? null
}
