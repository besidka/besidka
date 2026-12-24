import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SHARE_INDEXING_OPT_IN_SINCE,
  SHARE_SITEMAP_MIN_REPLY_CHARACTERS,
  buildShareSitemapXml,
  listShareSitemapEntries,
} from '~~/server/utils/chats/share-sitemap'
import {
  createChatContextTestDb,
} from '../../../../setup/helpers/chat-context-db'
import type {
  ChatContextTestDb,
} from '../../../../setup/helpers/chat-context-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const NOW = new Date('2026-12-24T12:00:00Z')
const NOW_SECONDS = NOW.getTime() / 1000
const LAST_MESSAGE_SECONDS = Date.UTC(2026, 10, 20, 8, 30) / 1000
const LONG_REPLY = 'a'.repeat(SHARE_SITEMAP_MIN_REPLY_CHARACTERS)

let testDb: ChatContextTestDb

function seedShare(input: {
  id: number
  slug: string
  revoked?: boolean
  expiresAtSeconds?: number | null
  reply?: string
}): void {
  testDb.insertChat({ id: input.id, userId: 1, slug: `chat-${input.id}` })
  testDb.insertMessage({
    id: input.id * 10,
    chatId: input.id,
    role: 'user',
    parts: [{ type: 'text', text: LONG_REPLY }],
    createdAtSeconds: LAST_MESSAGE_SECONDS - 60,
  })
  testDb.insertMessage({
    id: input.id * 10 + 1,
    chatId: input.id,
    role: 'assistant',
    parts: [
      { type: 'reasoning', text: LONG_REPLY },
      { type: 'text', text: input.reply ?? LONG_REPLY },
    ],
    createdAtSeconds: LAST_MESSAGE_SECONDS,
  })
  testDb.insertShare({
    id: input.id,
    chatId: input.id,
    slug: input.slug,
    revoked: input.revoked,
    expiresAtSeconds: input.expiresAtSeconds,
  })
  testDb.sqlite
    .prepare('update chat_shares set updated_at = ? where id = ?')
    .run(NOW_SECONDS - input.id, input.id)
}

async function listSlugs(): Promise<string[]> {
  const entries = await listShareSitemapEntries(testDb.db, NOW)

  return entries.map(entry => entry.slug)
}

beforeEach(() => {
  testDb = createChatContextTestDb()
})

afterEach(() => {
  testDb.close()
})

describe('listShareSitemapEntries', () => {
  it('lists an active opted-in share with its last message date', async () => {
    seedShare({ id: 1, slug: 'opted-in' })

    await expect(listShareSitemapEntries(testDb.db, NOW)).resolves.toEqual([
      {
        slug: 'opted-in',
        lastModified: new Date(LAST_MESSAGE_SECONDS * 1000),
      },
    ])
  })

  it('leaves out a share with indexing off', async () => {
    seedShare({ id: 1, slug: 'hidden' })
    testDb.sqlite.exec('update chat_shares set indexable = 0')

    await expect(listSlugs()).resolves.toEqual([])
  })

  it('leaves out revoked and expired shares', async () => {
    seedShare({ id: 1, slug: 'revoked', revoked: true })
    seedShare({ id: 2, slug: 'expired', expiresAtSeconds: NOW_SECONDS - 1 })
    seedShare({ id: 3, slug: 'expires-later', expiresAtSeconds: NOW_SECONDS + 1 })

    await expect(listSlugs()).resolves.toEqual(['expires-later'])
  })

  it(
    'leaves out a chat that holds Google data, even with a sharing opt-in, '
    + 'because the policy says it is never indexed',
    async () => {
      seedShare({ id: 1, slug: 'google' })
      testDb.sqlite.exec('update chats set google_data_at = 1790000000')
      testDb.sqlite.exec('update chat_shares set google_opt_in_at = 1790000000')

      await expect(listSlugs()).resolves.toEqual([])
    },
  )

  it(
    'leaves out a share saved while indexing was on by default, until its '
    + 'owner saves it again',
    async () => {
      const cutoffSeconds = SHARE_INDEXING_OPT_IN_SINCE.getTime() / 1000

      seedShare({ id: 1, slug: 'old-default' })
      testDb.sqlite
        .prepare('update chat_shares set created_at = ?, updated_at = ?')
        .run(cutoffSeconds - 100, cutoffSeconds - 1)

      await expect(listSlugs()).resolves.toEqual([])

      testDb.sqlite
        .prepare('update chat_shares set updated_at = ?')
        .run(cutoffSeconds)

      await expect(listSlugs()).resolves.toEqual(['old-default'])
    },
  )

  it('counts only assistant text toward the length floor', async () => {
    seedShare({ id: 1, slug: 'thin', reply: LONG_REPLY.slice(1) })

    await expect(listSlugs()).resolves.toEqual([])
  })
})

describe('buildShareSitemapXml', () => {
  it('writes one url per share on the given origin', () => {
    const xml = buildShareSitemapXml('https://besidka.com', [{
      slug: '01ABC',
      lastModified: new Date('2026-11-20T08:30:00Z'),
    }])

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<loc>https://besidka.com/shared/01ABC</loc>')
    expect(xml).toContain('<lastmod>2026-11-20T08:30:00.000Z</lastmod>')
    expect(xml.match(/<url>/g)).toHaveLength(1)
  })

  it('stays a valid empty urlset without shares', () => {
    const xml = buildShareSitemapXml('https://besidka.com', [])

    expect(xml).toContain('<urlset')
    expect(xml).toContain('</urlset>')
    expect(xml).not.toContain('<url>')
  })
})
