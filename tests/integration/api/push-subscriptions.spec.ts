import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import { drizzle } from 'drizzle-orm/d1'
import type { SQL } from 'drizzle-orm'
import * as schema from '../../../server/db/schema'
import {
  MAX_PUSH_SUBSCRIPTIONS_PER_USER,
} from '~~/server/utils/push'

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
  takePushNotices: vi.fn(),
  shipWideEventToAxiom: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/push-notices', () => ({
  holdPushNotice: vi.fn(),
  takeBackPushNotice: vi.fn(),
  takePushNotices: mocks.takePushNotices,
}))

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: mocks.shipWideEventToAxiom,
}))

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: mocks.loggerSet,
    getContext: () => ({}),
  }),
  createRequestLogger: () => ({
    set: mocks.loggerSet,
    emit: (event: unknown) => event,
  }),
  createError: (input: {
    status?: number
    message?: string
    why?: string
  }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, input)

    return exception
  },
}))

const INSERTED_ID = 500

const sqlBuilder = drizzle({} as any)

function renderCondition(condition: SQL) {
  return sqlBuilder.delete(schema.pushSubscriptions)
    .where(condition)
    .toSQL()
}

function createDb(
  existing: { id: number, userId?: number } | null = null,
  deletedRows: { id: number }[] = [],
  userRows: { id: number }[] = [],
) {
  const insertReturning = vi.fn(async () => [{ id: INSERTED_ID }])
  const insertValues = vi.fn(() => ({ returning: insertReturning }))
  const updateWhere = vi.fn(async (_condition: SQL) => undefined)
  const updateSet = vi.fn(() => ({ where: updateWhere }))
  const returning = vi.fn(async () => deletedRows)
  const deleteWhere = vi.fn(() => ({ returning }))
  const findManyUserRows = vi.fn(async () => userRows)

  return {
    db: {
      query: {
        pushSubscriptions: {
          findFirst: vi.fn(async () => existing),
          findMany: findManyUserRows,
        },
      },
      insert: vi.fn(() => ({ values: insertValues })),
      update: vi.fn(() => ({ set: updateSet })),
      delete: vi.fn(() => ({ where: deleteWhere })),
    },
    insertValues,
    updateSet,
    updateWhere,
    deleteWhere,
    returning,
    findManyUserRows,
  }
}

function createRows(count: number) {
  return Array.from({ length: count }, (_row, index) => {
    return { id: count - index }
  })
}

describe('push subscription API', () => {
  beforeEach(() => {
    vi.resetModules()
    mocks.loggerSet.mockClear()
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('assertNotCrossSiteRequest', assertNotCrossSiteRequest)
    vi.stubGlobal('getRequestHeader', (
      event: { headers?: Record<string, string> },
      key: string,
    ) => event.headers?.[key.toLowerCase()])
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('setResponseStatus', vi.fn())
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '7' },
    }))
    vi.stubGlobal('useUnauthorizedError', vi.fn(() => {
      throw new Error('Unauthorized')
    }))
    vi.stubGlobal('isAllowedPushServiceEndpoint', vi.fn(() => true))
  })

  describe('subscribe', () => {
    async function getHandler() {
      const module = await import(
        '../../../server/api/v1/push/subscribe.post'
      )

      return module.default
    }

    it('inserts a new subscription for the current user', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
        userId: 7,
        endpoint: 'https://push.example.com/sub-1',
        p256dhKey: 'p256dh-key',
        authKey: 'auth-key',
      }))
      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        push: expect.objectContaining({
          operation: 'subscribe',
          userId: 7,
        }),
      }))
    })

    it('stamps lastSeenAt on insert', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()
      const before = Date.now()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      const inserted = (insertValues.mock.calls[0] as unknown[])[0] as {
        lastSeenAt: Date
      }

      expect(inserted.lastSeenAt).toBeInstanceOf(Date)
      expect(inserted.lastSeenAt.getTime()).toBeGreaterThanOrEqual(before)
    })

    it('stamps lastSeenAt on update of an existing endpoint', async () => {
      const { db, updateSet } = createDb({ id: 99, userId: 7 })

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()
      const before = Date.now()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      const updated = (updateSet.mock.calls[0] as unknown[])[0] as {
        lastSeenAt: Date
      }

      expect(updated.lastSeenAt).toBeInstanceOf(Date)
      expect(updated.lastSeenAt.getTime()).toBeGreaterThanOrEqual(before)
    })

    it('deletes the previous endpoint row scoped to the current user', async () => {
      const { db, deleteWhere, insertValues } = createDb(null, [{ id: 41 }])

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-2',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: 'https://push.example.com/sub-1',
        },
      } as any)

      expect(insertValues).toHaveBeenCalledTimes(1)
      expect(deleteWhere).toHaveBeenCalledTimes(1)

      const rendered = renderCondition(
        (deleteWhere.mock.calls[0] as unknown[])[0] as SQL,
      )

      expect(rendered.sql).toContain('"endpoint"')
      expect(rendered.sql).toContain('"user_id"')
      expect(rendered.params).toEqual([
        'https://push.example.com/sub-1',
        7,
      ])
      expect(mocks.loggerSet).toHaveBeenCalledWith({
        attributes: { push: { previousEndpointRemoved: true } },
      })
    })

    it('never deletes another user row through previousEndpoint', async () => {
      const { db, deleteWhere } = createDb(null, [])

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-2',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: 'https://push.example.com/other-users-sub',
        },
      } as any)

      const rendered = renderCondition(
        (deleteWhere.mock.calls[0] as unknown[])[0] as SQL,
      )

      expect(rendered.params).toEqual([
        'https://push.example.com/other-users-sub',
        7,
      ])
      expect(mocks.loggerSet).toHaveBeenCalledWith({
        attributes: { push: { previousEndpointRemoved: false } },
      })
    })

    it('skips deletion when previousEndpoint equals the endpoint', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: 'https://push.example.com/sub-1',
        },
      } as any)

      expect(deleteWhere).not.toHaveBeenCalled()
    })

    it('skips deletion when previousEndpoint is absent', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(deleteWhere).not.toHaveBeenCalled()
    })

    it('rejects a previousEndpoint that is not a url', async () => {
      const { db } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: 'not-a-url',
        },
      } as any)).rejects.toThrow('Invalid push subscription body')
    })

    it('rejects a previousEndpoint longer than 2048 chars', async () => {
      const { db } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()
      const longEndpoint = `https://push.example.com/${'a'.repeat(2050)}`

      await expect(handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: longEndpoint,
        },
      } as any)).rejects.toThrow('Invalid push subscription body')
    })

    it('rejects a p256dh key longer than 128 chars', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'a'.repeat(129), auth: 'auth-key' },
        },
      } as any)).rejects.toThrow('Invalid push subscription body')
      expect(insertValues).not.toHaveBeenCalled()
    })

    it('rejects an auth key longer than 64 chars', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'a'.repeat(65) },
        },
      } as any)).rejects.toThrow('Invalid push subscription body')
      expect(insertValues).not.toHaveBeenCalled()
    })

    it('accepts real-world sized p256dh and auth keys', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledTimes(1)
    })

    it('does not trim while the user is at or below the cap', async () => {
      const { db, deleteWhere, insertValues } = createDb(
        null,
        [],
        createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER),
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-new',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(deleteWhere).not.toHaveBeenCalled()
      expect(insertValues).toHaveBeenCalledTimes(1)
    })

    it('trims the oldest rows, scoped to the user, after inserting past the cap', async () => {
      const olderRows = createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER)
      const { db, deleteWhere, insertValues, findManyUserRows } = createDb(
        null,
        [],
        [{ id: INSERTED_ID }, ...olderRows],
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-new',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(findManyUserRows).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId: 7 },
        limit: MAX_PUSH_SUBSCRIPTIONS_PER_USER + 1,
      }))
      expect(deleteWhere).toHaveBeenCalledTimes(1)

      const rendered = renderCondition(
        (deleteWhere.mock.calls[0] as unknown[])[0] as SQL,
      )
      const keptIds = olderRows
        .slice(0, MAX_PUSH_SUBSCRIPTIONS_PER_USER - 1)
        .map(row => row.id)

      expect(rendered.sql).toContain('"user_id"')
      expect(rendered.sql).toContain('not in')
      expect(rendered.params).toEqual([7, INSERTED_ID, ...keptIds])
      expect(deleteWhere.mock.invocationCallOrder[0])
        .toBeGreaterThan(insertValues.mock.invocationCallOrder[0]!)
    })

    it('trims to the cap and keeps the row when an endpoint owned by another user is reassigned', async () => {
      const olderRows = createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER)
      const { db, deleteWhere, updateSet } = createDb(
        { id: 99, userId: 3 },
        [],
        [{ id: 99 }, ...olderRows],
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      expect(updateSet).toHaveBeenCalledTimes(1)
      expect(deleteWhere).toHaveBeenCalledTimes(1)

      const rendered = renderCondition(
        (deleteWhere.mock.calls[0] as unknown[])[0] as SQL,
      )
      const keptIds = olderRows
        .slice(0, MAX_PUSH_SUBSCRIPTIONS_PER_USER - 1)
        .map(row => row.id)

      expect(rendered.sql).toContain('"user_id"')
      expect(rendered.params).toEqual([7, 99, ...keptIds])
      expect(rendered.params).toHaveLength(MAX_PUSH_SUBSCRIPTIONS_PER_USER + 1)
    })

    it('keeps the written row even when it ranks outside the newest rows', async () => {
      const rows = createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER + 1)
      const { db, deleteWhere } = createDb(
        { id: 1, userId: 7 },
        [],
        rows,
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      const rendered = renderCondition(
        (deleteWhere.mock.calls[0] as unknown[])[0] as SQL,
      )
      const otherIds = rows
        .map(row => row.id)
        .filter(id => id !== 1)
        .slice(0, MAX_PUSH_SUBSCRIPTIONS_PER_USER - 1)

      expect(rendered.params).toEqual([7, 1, ...otherIds])
    })

    it('does not trim when a reassigned endpoint leaves the user at the cap', async () => {
      const { db, deleteWhere, findManyUserRows } = createDb(
        { id: 99, userId: 3 },
        [],
        createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER),
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      expect(findManyUserRows).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId: 7 },
      }))
      expect(deleteWhere).not.toHaveBeenCalled()
    })

    it('trims after the previous endpoint row is removed', async () => {
      const { db, deleteWhere } = createDb(
        null,
        [{ id: 41 }],
        [{ id: INSERTED_ID }, ...createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER)],
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-2',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: 'https://push.example.com/sub-1',
        },
      } as any)

      expect(deleteWhere).toHaveBeenCalledTimes(2)

      const trimRendered = renderCondition(
        (deleteWhere.mock.calls[1] as unknown[])[0] as SQL,
      )

      expect(trimRendered.sql).toContain('not in')
    })

    it('still inserts the new endpoint when the user is over the cap', async () => {
      const { db, insertValues } = createDb(
        null,
        [],
        [{ id: INSERTED_ID }, ...createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER)],
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-new',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
        userId: 7,
        endpoint: 'https://push.example.com/sub-new',
      }))
    })

    it('does not trim when re-subscribing an existing endpoint at the cap', async () => {
      const { db, deleteWhere, updateSet } = createDb(
        { id: 99, userId: 7 },
        [],
        createRows(MAX_PUSH_SUBSCRIPTIONS_PER_USER),
      )

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      expect(deleteWhere).not.toHaveBeenCalled()
      expect(updateSet).toHaveBeenCalledTimes(1)
    })

    it('captures the request origin server-side, not from client input', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        url: new URL(
          'https://pr-292-besidka.chernenko.workers.dev'
          + '/api/v1/push/subscribe',
        ),
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          origin: 'https://attacker.example.com',
        },
      } as any)

      expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
        origin: 'https://pr-292-besidka.chernenko.workers.dev',
      }))
    })

    it('stores the scheme the Worker received, not the one h3 reports', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        url: new URL('http://besidka.com/api/v1/push/subscribe'),
        context: {
          cloudflare: {
            url: new URL('https://besidka.com/api/v1/push/subscribe'),
          },
        },
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
        origin: 'https://besidka.com',
      }))
    })

    it('falls back to an undefined origin when the request URL cannot be derived', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
        origin: undefined,
      }))
    })

    it('re-associates an existing subscription endpoint with the current user', async () => {
      const { db, updateSet } = createDb({ id: 99, userId: 7 })

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        url: new URL('https://app.besidka.com/api/v1/push/subscribe'),
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
        userId: 7,
        p256dhKey: 'new-p256dh',
        authKey: 'new-auth',
        origin: 'https://app.besidka.com',
      }))
    })

    it('logs a reassignment when the endpoint belonged to a different user', async () => {
      const { db } = createDb({ id: 99, userId: 3 })

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        push: expect.objectContaining({
          operation: 'reassign',
          fromUserId: 3,
          toUserId: 7,
        }),
      }))
    })

    it('logs a resubscribe, not a reassignment, for the same user', async () => {
      const { db } = createDb({ id: 99, userId: 7 })

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'new-p256dh', auth: 'new-auth' },
        },
      } as any)

      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        push: expect.objectContaining({
          operation: 'resubscribe',
          userId: 7,
        }),
      }))
      expect(mocks.loggerSet).not.toHaveBeenCalledWith(expect.objectContaining({
        push: expect.objectContaining({ operation: 'reassign' }),
      }))
    })

    it('rejects an invalid subscription body', async () => {
      const { db } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: { endpoint: 'not-a-url' },
      } as any)).rejects.toThrow('Invalid push subscription body')
    })

    it('rejects unauthenticated requests', async () => {
      vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue(null))

      const { db } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'a', auth: 'b' },
        },
      } as any)).rejects.toThrow('Unauthorized')
    })

    it('rejects cross-site requests without touching the database', async () => {
      const { db, insertValues, updateSet, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        headers: { 'sec-fetch-site': 'cross-site' },
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          previousEndpoint: 'https://push.example.com/sub-0',
        },
      } as any)).rejects.toMatchObject({ status: 403 })
      expect(insertValues).not.toHaveBeenCalled()
      expect(updateSet).not.toHaveBeenCalled()
      expect(deleteWhere).not.toHaveBeenCalled()
    })

    it('rejects cross-site requests before the session lookup', async () => {
      const { db } = createDb(null)
      const useUserSession = vi.fn().mockResolvedValue({ user: { id: '7' } })

      vi.stubGlobal('useUserSession', useUserSession)
      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        headers: { 'sec-fetch-site': 'cross-site' },
        body: {},
      } as any)).rejects.toMatchObject({ status: 403 })
      expect(useUserSession).not.toHaveBeenCalled()
    })

    it('accepts requests where sec-fetch-site is missing', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        headers: {},
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledTimes(1)
    })

    it('accepts same-origin requests', async () => {
      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        headers: { 'sec-fetch-site': 'same-origin' },
        body: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      } as any)

      expect(insertValues).toHaveBeenCalledTimes(1)
    })

    it('rejects an endpoint host outside the push service allowlist', async () => {
      vi.stubGlobal('isAllowedPushServiceEndpoint', vi.fn(() => false))

      const { db, insertValues } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {
          endpoint: 'https://attacker.example.com/collect',
          keys: { p256dh: 'a', auth: 'b' },
        },
      } as any)).rejects.toThrow('Unrecognized push subscription endpoint')
      expect(insertValues).not.toHaveBeenCalled()
    })
  })

  describe('presence', () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/sub-1'

    async function getHandler() {
      const module = await import(
        '../../../server/api/v1/push/presence.post'
      )

      return module.default
    }

    function createPresenceDb(updatedRows: { id: number }[]) {
      const updateReturning = vi.fn(async () => updatedRows)
      const updateWhere = vi.fn((_condition: SQL) => {
        return { returning: updateReturning }
      })
      const updateSet = vi.fn(() => ({ where: updateWhere }))
      const db = { update: vi.fn(() => ({ set: updateSet })) }

      vi.stubGlobal('useDb', () => db)

      return { db, updateSet, updateWhere, updateReturning }
    }

    beforeEach(() => {
      mocks.takePushNotices.mockReset()
      mocks.takePushNotices.mockResolvedValue([])
      mocks.shipWideEventToAxiom.mockClear()
    })

    it('refreshes last seen of the own subscription only', async () => {
      const { updateSet, updateWhere } = createPresenceDb([{ id: 31 }])
      const handler = await getHandler()
      const before = Date.now()

      await handler({ body: { endpoint } } as any)

      const [values] = updateSet.mock.calls[0] as unknown as [
        { lastSeenAt: Date },
      ]
      const condition = renderCondition(updateWhere.mock.calls[0]![0])

      expect(Object.keys(values)).toEqual(['lastSeenAt'])
      expect(values.lastSeenAt.getTime()).toBeGreaterThanOrEqual(before)
      expect(condition.sql).toContain('"endpoint" = ?')
      expect(condition.sql).toContain('"user_id" = ?')
      expect(condition.params).toEqual([endpoint, 7])
    })

    it('answers with the notices held for this device', async () => {
      const notices = [{ title: 'Your research is ready', url: '/chats/a' }]
      const { db } = createPresenceDb([{ id: 31 }])

      mocks.takePushNotices.mockResolvedValue(notices)

      const handler = await getHandler()

      expect(await handler({ body: { endpoint } } as any)).toEqual({ notices })
      expect(mocks.takePushNotices).toHaveBeenCalledExactlyOnceWith(db, 7, 31)
    })

    it('answers without notices for an unknown endpoint', async () => {
      createPresenceDb([])

      const handler = await getHandler()

      expect(await handler({ body: { endpoint } } as any))
        .toEqual({ notices: [] })
      expect(mocks.takePushNotices).not.toHaveBeenCalled()
    })

    it('logs a database error, which the request log leaves out', async () => {
      const { updateReturning } = createPresenceDb([])
      const waitUntil = vi.fn()

      updateReturning.mockRejectedValue(new Error('database is down'))

      const handler = await getHandler()

      await expect(handler({
        body: { endpoint },
        context: { cloudflare: { context: { waitUntil } } },
      } as any)).rejects.toMatchObject({ status: 500 })
      expect(mocks.shipWideEventToAxiom).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ status: 500 }),
      )
      expect(waitUntil).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(mocks.loggerSet.mock.calls)).not.toContain(endpoint)
    })

    it('rejects a cross-site request before the session lookup', async () => {
      const { db, updateSet } = createDb(null)
      const useUserSession = vi.fn().mockResolvedValue({ user: { id: '7' } })

      vi.stubGlobal('useDb', () => db)
      vi.stubGlobal('useUserSession', useUserSession)

      const handler = await getHandler()

      await expect(handler({
        headers: { 'sec-fetch-site': 'cross-site' },
        body: { endpoint },
      } as any)).rejects.toMatchObject({ status: 403 })
      expect(useUserSession).not.toHaveBeenCalled()
      expect(updateSet).not.toHaveBeenCalled()
    })

    it('rejects a signed-out request', async () => {
      const { db, updateSet } = createDb(null)

      vi.stubGlobal('useDb', () => db)
      vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue(null))

      const handler = await getHandler()

      await expect(handler({ body: { endpoint } } as any))
        .rejects.toThrow('Unauthorized')
      expect(updateSet).not.toHaveBeenCalled()
    })

    it('rejects a body without a valid endpoint', async () => {
      const { db, updateSet } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({ body: { endpoint: 'nope' } } as any))
        .rejects.toMatchObject({ status: 400 })
      expect(updateSet).not.toHaveBeenCalled()
    })
  })

  describe('unsubscribe', () => {
    async function getHandler() {
      const module = await import(
        '../../../server/api/v1/push/unsubscribe.post'
      )

      return module.default
    }

    it('deletes the subscription scoped to the current user', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        body: { endpoint: 'https://push.example.com/sub-1' },
      } as any)

      expect(deleteWhere).toHaveBeenCalledTimes(1)
      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        push: expect.objectContaining({
          operation: 'unsubscribe',
          userId: 7,
        }),
      }))
    })

    it('rejects cross-site requests without deleting anything', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        headers: { 'sec-fetch-site': 'cross-site' },
        body: { endpoint: 'https://push.example.com/sub-1' },
      } as any)).rejects.toMatchObject({ status: 403 })
      expect(deleteWhere).not.toHaveBeenCalled()
    })

    it('rejects cross-site requests before the session lookup', async () => {
      const { db } = createDb(null)
      const useUserSession = vi.fn().mockResolvedValue({ user: { id: '7' } })

      vi.stubGlobal('useUserSession', useUserSession)
      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        headers: { 'sec-fetch-site': 'cross-site' },
        body: {},
      } as any)).rejects.toMatchObject({ status: 403 })
      expect(useUserSession).not.toHaveBeenCalled()
    })

    it('accepts requests where sec-fetch-site is missing', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        headers: {},
        body: { endpoint: 'https://push.example.com/sub-1' },
      } as any)

      expect(deleteWhere).toHaveBeenCalledTimes(1)
    })

    it('accepts same-origin requests', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await handler({
        headers: { 'sec-fetch-site': 'same-origin' },
        body: { endpoint: 'https://push.example.com/sub-1' },
      } as any)

      expect(deleteWhere).toHaveBeenCalledTimes(1)
    })

    it('rejects an endpoint longer than 2048 chars', async () => {
      const { db, deleteWhere } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {
          endpoint: `https://push.example.com/${'a'.repeat(2050)}`,
        },
      } as any)).rejects.toThrow('Invalid unsubscribe body')
      expect(deleteWhere).not.toHaveBeenCalled()
    })

    it('rejects an invalid unsubscribe body', async () => {
      const { db } = createDb(null)

      vi.stubGlobal('useDb', () => db)

      const handler = await getHandler()

      await expect(handler({
        body: {},
      } as any)).rejects.toThrow('Invalid unsubscribe body')
    })
  })
})
