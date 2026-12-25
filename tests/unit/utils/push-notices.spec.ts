import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  holdPushNotice,
  takeBackPushNotice,
  takePushNotices,
} from '../../../server/utils/push-notices'

const NOTICE = { title: 'Your research is ready', url: '/chats/report' }

describe('push notices', () => {
  let sqlite: InstanceType<typeof Database>
  let db: any

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.exec(`
      CREATE TABLE push_subscriptions (id integer PRIMARY KEY);
      CREATE TABLE push_notices (
        id integer PRIMARY KEY AUTOINCREMENT,
        created_at integer NOT NULL,
        updated_at integer NOT NULL,
        user_id integer NOT NULL,
        subscription_id integer NOT NULL
          REFERENCES push_subscriptions(id) ON DELETE CASCADE,
        title text NOT NULL,
        url text NOT NULL
      );
      INSERT INTO push_subscriptions (id) VALUES (1), (2);
    `)
    db = drizzle({ client: sqlite })
  })

  afterEach(() => {
    sqlite.close()
  })

  it('lets the open page take a notice, and then the server not', async () => {
    const noticeId = await holdPushNotice(db, 7, 1, NOTICE)

    expect(await takePushNotices(db, 7, 1)).toEqual([NOTICE])
    expect(await takeBackPushNotice(db, noticeId)).toBe(false)
  })

  it('lets the server take a notice back, and then the page not', async () => {
    const noticeId = await holdPushNotice(db, 7, 1, NOTICE)

    expect(await takeBackPushNotice(db, noticeId)).toBe(true)
    expect(await takePushNotices(db, 7, 1)).toEqual([])
  })

  it('stores only the title and the link of the push', async () => {
    await holdPushNotice(db, 7, 1, { ...NOTICE, body: 'secret' } as any)

    expect(JSON.stringify(sqlite.prepare('SELECT * FROM push_notices').all()))
      .not.toContain('secret')
  })

  it('takes only the notices of this device and this user', async () => {
    await holdPushNotice(db, 7, 1, NOTICE)
    await holdPushNotice(db, 7, 2, NOTICE)
    await holdPushNotice(db, 8, 1, NOTICE)

    expect(await takePushNotices(db, 7, 1)).toHaveLength(1)
    expect(sqlite.prepare('SELECT count(*) AS count FROM push_notices').get())
      .toEqual({ count: 2 })
  })

  it('asks for the push when the notice cannot be read', async () => {
    const noticeId = await holdPushNotice(db, 7, 1, NOTICE)

    sqlite.exec('DROP TABLE push_notices')

    expect(await takeBackPushNotice(db, noticeId)).toBe(true)
  })
})
