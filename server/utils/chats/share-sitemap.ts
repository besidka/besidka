import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { buildActiveShareFilter } from '~~/server/utils/chats/share-management'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

/**
 * Until #577 the share dialog had search indexing on by default, so an older
 * row says nothing about what its owner chose. Saving such a share again
 * updates `updatedAt` and lets it in.
 */
export const SHARE_INDEXING_OPT_IN_SINCE = new Date('2026-10-29T00:00:00Z')

export const SHARE_SITEMAP_MIN_REPLY_CHARACTERS = 1_000

export const SHARE_SITEMAP_MAX_URLS = 5_000

export interface ShareSitemapEntry {
  slug: string
  lastModified: Date
}

/**
 * Public chat shares whose owner turned search indexing on. The conditions
 * mirror `resolveActiveShareBySlug`: a share that is revoked, expired or holds
 * Google data, or whose owner left the organization, never appears. Chats with
 * little assistant text are left out, because thin pages lower how a search
 * engine rates the whole site.
 */
export async function listShareSitemapEntries(
  db: DbClient,
  now: Date = new Date(),
): Promise<ShareSitemapEntry[]> {
  const replyCharacters = sql<number>`(
    select coalesce(sum(length(json_extract(part.value, '$.text'))), 0)
    from ${schema.messages}, json_each(${schema.messages.parts}) as part
    where ${schema.messages.chatId} = ${schema.chatShares.chatId}
      and ${schema.messages.role} = 'assistant'
      and json_extract(part.value, '$.type') = 'text'
  )`
  const lastMessageAt = sql<number | null>`(
    select max(${schema.messages.createdAt})
    from ${schema.messages}
    where ${schema.messages.chatId} = ${schema.chatShares.chatId}
  )`.mapWith(Number)

  const rows = await db
    .select({
      slug: schema.chatShares.slug,
      updatedAt: schema.chatShares.updatedAt,
      lastMessageAt,
    })
    .from(schema.chatShares)
    .innerJoin(schema.chats, eq(schema.chats.id, schema.chatShares.chatId))
    .where(and(
      eq(schema.chatShares.indexable, true),
      buildActiveShareFilter(now),
      gte(schema.chatShares.updatedAt, SHARE_INDEXING_OPT_IN_SINCE),
      isNull(schema.chats.googleDataAt),
      isInReachableSpace(schema.chats),
      sql`${replyCharacters} >= ${SHARE_SITEMAP_MIN_REPLY_CHARACTERS}`,
    ))
    .orderBy(desc(schema.chatShares.updatedAt))
    .limit(SHARE_SITEMAP_MAX_URLS)

  return rows.flatMap((row) => {
    if (!row.slug) {
      return []
    }

    return [{
      slug: row.slug,
      lastModified: row.lastMessageAt
        ? new Date(row.lastMessageAt * 1000)
        : row.updatedAt,
    }]
  })
}

export function buildShareSitemapXml(
  origin: string,
  entries: ShareSitemapEntry[],
): string {
  const urls = entries.map((entry) => {
    const location = `${origin}/shared/${encodeURIComponent(entry.slug)}`

    return `  <url>
    <loc>${location}</loc>
    <lastmod>${entry.lastModified.toISOString()}</lastmod>
  </url>`
  })

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}
