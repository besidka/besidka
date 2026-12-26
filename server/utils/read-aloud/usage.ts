import { eq, sql } from 'drizzle-orm'
import type { ReadAloudUsage } from '#shared/types/read-aloud.d'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

/**
 * Adds one piece to the cost of the message. It is a single UPDATE, because
 * the browser asks for the next piece while this one still plays, so two
 * requests can end together.
 */
export async function recordReadAloudUsage(
  db: DbClient,
  messageRowId: string,
  usage: ReadAloudUsage,
): Promise<void> {
  const stored = sql`coalesce(${schema.messages.readAloud}, '{}')`
  const path = `$."${usage.model}"`

  function add(field: string, value: number) {
    return sql`coalesce(json_extract(${stored}, ${`${path}.${field}`}), 0) + ${value}`
  }

  await db.update(schema.messages)
    .set({
      readAloud: sql`json_set(${stored}, ${path}, json_object('route', ${usage.route}, 'characters', ${add('characters', usage.characters)}, 'seconds', ${add('seconds', usage.seconds)}, 'requests', ${add('requests', usage.requests)}, 'cost', ${add('cost', usage.cost)}))`,
    })
    .where(eq(schema.messages.id, messageRowId))
}
