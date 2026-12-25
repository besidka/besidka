import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  buildPushRequest: vi.fn(async () => ({
    headers: { authorization: 'vapid t=...' },
    body: new Uint8Array([1, 2, 3]),
  })),
  loggerSet: vi.fn(),
  loggerEmit: vi.fn(() => ({ message: 'Push notification send completed' })),
  createRequestLogger: vi.fn(),
  shipWideEventToAxiom: vi.fn(async () => undefined),
  holdPushNotice: vi.fn(),
  takeBackPushNotice: vi.fn(),
}))

vi.mock('../../../server/utils/push-notices', () => ({
  holdPushNotice: mocks.holdPushNotice,
  takeBackPushNotice: mocks.takeBackPushNotice,
}))

vi.mock('../../../server/utils/push-protocol', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../../server/utils/push-protocol')
  >()

  return {
    ...actual,
    buildPushRequest: mocks.buildPushRequest,
  }
})

vi.mock('evlog', () => ({
  createRequestLogger: mocks.createRequestLogger,
}))

vi.mock('../../../server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: mocks.shipWideEventToAxiom,
}))

const validRawPublicKey = Buffer.concat([
  Buffer.from([4]),
  Buffer.alloc(64, 7),
]).toString('base64url')

const configuredVapid = {
  subject: 'mailto:test@example.com' as string | undefined,
  publicKey: validRawPublicKey as string | undefined,
  privateKey: 'private-key' as string | undefined,
}

const unconfiguredVapid = {
  subject: undefined as string | undefined,
  publicKey: undefined as string | undefined,
  privateKey: undefined as string | undefined,
}

function createSubscription(overrides: Partial<{
  id: number
  endpoint: string
  p256dhKey: string
  authKey: string
  origin: string | null
  lastSeenAt: Date | null
}> = {}) {
  return {
    id: 1,
    endpoint: 'https://fcm.googleapis.com/fcm/send/sub-1',
    p256dhKey: 'p256dh-key',
    authKey: 'auth-key',
    origin: null,
    lastSeenAt: null,
    ...overrides,
  }
}

function createDb(subscriptions: ReturnType<typeof createSubscription>[]) {
  const deleteWhere = vi.fn(async () => undefined)
  const remove = vi.fn(() => ({ where: deleteWhere }))

  return {
    db: {
      query: {
        pushSubscriptions: {
          findMany: vi.fn(async () => subscriptions),
        },
      },
      delete: remove,
    },
    deleteWhere,
    remove,
  }
}

async function importPushUtils() {
  return import('../../../server/utils/push')
}

describe('push utils', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let waitUntilMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mocks.buildPushRequest.mockClear()
    mocks.loggerSet.mockClear()
    mocks.loggerEmit.mockClear()
    mocks.shipWideEventToAxiom.mockClear()
    mocks.createRequestLogger.mockClear()
    mocks.createRequestLogger.mockReturnValue({
      set: mocks.loggerSet,
      emit: mocks.loggerEmit,
    })
    fetchMock = vi.fn(async () => new Response(null, { status: 201 }))
    waitUntilMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reports unconfigured when either VAPID key is missing', async () => {
    const { isPushConfigured } = await importPushUtils()

    expect(isPushConfigured(unconfiguredVapid)).toBe(false)
    expect(isPushConfigured(configuredVapid)).toBe(true)
  })

  it('reports unconfigured when the VAPID subject is missing', async () => {
    const { isPushConfigured } = await importPushUtils()

    expect(isPushConfigured({
      ...configuredVapid,
      subject: undefined,
    })).toBe(false)
  })

  it('prepends mailto: to a bare VAPID subject address', async () => {
    const { buildVapidSubject } = await importPushUtils()

    expect(buildVapidSubject('abuse@besidka.com'))
      .toBe('mailto:abuse@besidka.com')
  })

  it('leaves an already-prefixed VAPID subject untouched', async () => {
    const { buildVapidSubject } = await importPushUtils()

    expect(buildVapidSubject('mailto:abuse@besidka.com'))
      .toBe('mailto:abuse@besidka.com')
    expect(buildVapidSubject('https://besidka.com/contact'))
      .toBe('https://besidka.com/contact')
  })

  it('returns undefined for an empty VAPID subject', async () => {
    const { buildVapidSubject } = await importPushUtils()

    expect(buildVapidSubject('')).toBeUndefined()
  })

  it('recognizes known push service endpoint hosts', async () => {
    const { isAllowedPushServiceEndpoint } = await importPushUtils()

    expect(isAllowedPushServiceEndpoint(
      'https://fcm.googleapis.com/fcm/send/abc',
    )).toBe(true)
    expect(isAllowedPushServiceEndpoint(
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
    )).toBe(true)
    expect(isAllowedPushServiceEndpoint(
      'https://web.push.apple.com/abc',
    )).toBe(true)
  })

  it('requires the https scheme for known push service hosts', async () => {
    const { isAllowedPushServiceEndpoint } = await importPushUtils()

    expect(isAllowedPushServiceEndpoint(
      'http://fcm.googleapis.com/fcm/send/abc',
    )).toBe(false)
    expect(isAllowedPushServiceEndpoint(
      'ftp://updates.push.services.mozilla.com/wpush/v2/abc',
    )).toBe(false)
    expect(isAllowedPushServiceEndpoint(
      'http://web.push.apple.com/abc',
    )).toBe(false)
  })

  it('rejects an endpoint host that is not a known push service', async () => {
    const { isAllowedPushServiceEndpoint } = await importPushUtils()

    expect(isAllowedPushServiceEndpoint(
      'https://attacker.example.com/collect',
    )).toBe(false)
    expect(isAllowedPushServiceEndpoint('not-a-url')).toBe(false)
  })

  it('does nothing when VAPID keys are not configured', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription()])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      unconfiguredVapid,
      waitUntilMock,
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expect(mocks.createRequestLogger).not.toHaveBeenCalled()
  })

  it('does nothing when the user has no subscriptions', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expect(mocks.createRequestLogger).not.toHaveBeenCalled()
  })

  it('skips a subscription whose endpoint is not allowlisted', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const subscription = createSubscription({
      endpoint: 'https://attacker.example.com/collect',
    })
    const { db, remove } = createDb([subscription])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({ userId: 1, rejected: 1, sent: 0 }),
    }))
  })

  it('sends to every subscription sequentially', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const subscriptions = [
      createSubscription({
        id: 1,
        endpoint: 'https://fcm.googleapis.com/fcm/send/a',
      }),
      createSubscription({
        id: 2,
        endpoint: 'https://fcm.googleapis.com/fcm/send/b',
      }),
    ]
    const { db } = createDb(subscriptions)

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 'Your response is ready', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://fcm.googleapis.com/fcm/send/a',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://fcm.googleapis.com/fcm/send/b',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({
        userId: 1,
        subscriptionCount: 2,
        sent: 2,
      }),
    }))
  })

  it('requests a 5-minute TTL with normal urgency and the VAPID pair', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription()])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(mocks.buildPushRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: JSON.stringify({ title: 't', body: 'b', url: '/chats/1' }),
        ttl: 300,
        urgency: 'normal',
        vapid: {
          publicKey: configuredVapid.publicKey,
          privateKey: configuredVapid.privateKey,
          subject: 'mailto:test@example.com',
        },
      }),
    )
  })

  it('passes a caller-chosen TTL and urgency through to the request', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription()])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/admin' },
      configuredVapid,
      waitUntilMock,
      undefined,
      { ttl: 600, urgency: 'high' },
    )

    expect(mocks.buildPushRequest).toHaveBeenCalledWith(
      expect.objectContaining({ ttl: 600, urgency: 'high' }),
    )
  })

  it('reports unconfigured when the public key is not a raw EC point', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription()])

    const result = await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      { ...configuredVapid, publicKey: 'not-a-point' },
      waitUntilMock,
    )

    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes the subscription when the push service reports it gone (410)', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 410 }))

    const { sendPushNotificationToUser } = await importPushUtils()
    const subscription = createSubscription({ id: 42 })
    const { db, remove, deleteWhere } = createDb([subscription])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(remove).toHaveBeenCalledTimes(1)
    expect(deleteWhere).toHaveBeenCalledTimes(1)
    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({ staleRemoved: 1 }),
    }))
  })

  it('deletes the subscription when the push service reports it missing (404)', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }))

    const { sendPushNotificationToUser } = await importPushUtils()
    const { db, remove } = createDb([createSubscription()])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('logs without throwing when the push send fails for another reason', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))

    const { sendPushNotificationToUser } = await importPushUtils()
    const { db, remove } = createDb([createSubscription()])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(remove).not.toHaveBeenCalled()
    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({ failed: 1 }),
    }))
    expect(mocks.loggerEmit).toHaveBeenCalledWith(expect.objectContaining({
      status: 502,
    }))
  })

  it('logs without throwing when fetch itself rejects', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))

    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription()])

    await expect(sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )).resolves.toEqual({
      sent: 0,
      staleRemoved: 0,
      rejected: 0,
      failed: 1,
      failures: [{
        host: 'fcm.googleapis.com',
        status: 0,
        reason: 'network down',
      }],
    })

    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({ failed: 1 }),
    }))
  })

  it('ships the wide event to Axiom via waitUntil instead of the racing request logger', async () => {
    const wideEvent = { message: 'Push notification send completed' }

    mocks.loggerEmit.mockReturnValue(wideEvent)

    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription()])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(waitUntilMock).toHaveBeenCalledTimes(1)
    expect(mocks.shipWideEventToAxiom).toHaveBeenCalledWith(wideEvent)
  })

  it('sends only to subscriptions matching the target origin', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const subscriptions = [
      createSubscription({
        id: 1,
        endpoint: 'https://fcm.googleapis.com/fcm/send/a',
        origin: 'https://pr-291-besidka.chernenko.workers.dev',
      }),
      createSubscription({
        id: 2,
        endpoint: 'https://fcm.googleapis.com/fcm/send/b',
        origin: 'https://pr-292-besidka.chernenko.workers.dev',
      }),
    ]
    const { db } = createDb(subscriptions)

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
      'https://pr-292-besidka.chernenko.workers.dev',
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://fcm.googleapis.com/fcm/send/b',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({
        subscriptionCount: 1,
        totalSubscriptionCount: 2,
      }),
    }))
  })

  it.each([
    ['http', 'https'],
    ['https', 'http'],
  ])('matches a row saved with %s when the target is %s', async (
    storedScheme,
    targetScheme,
  ) => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([
      createSubscription({
        id: 1,
        endpoint: 'https://fcm.googleapis.com/fcm/send/a',
        origin: 'http://pr-291-besidka.chernenko.workers.dev',
      }),
      createSubscription({
        id: 2,
        endpoint: 'https://fcm.googleapis.com/fcm/send/b',
        origin: `${storedScheme}://besidka.com`,
      }),
      createSubscription({
        id: 3,
        endpoint: 'https://fcm.googleapis.com/fcm/send/c',
        origin: `${targetScheme}://besidka.com`,
      }),
      createSubscription({
        id: 4,
        endpoint: 'https://fcm.googleapis.com/fcm/send/d',
        origin: 'not a url',
      }),
    ])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
      `${targetScheme}://besidka.com`,
    )

    expect(fetchMock.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      'https://fcm.googleapis.com/fcm/send/b',
      'https://fcm.googleapis.com/fcm/send/c',
    ])
  })

  it('falls back to every subscription when none match the target origin', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const subscriptions = [
      createSubscription({
        id: 1,
        endpoint: 'https://fcm.googleapis.com/fcm/send/a',
        origin: 'https://pr-291-besidka.chernenko.workers.dev',
      }),
      createSubscription({
        id: 2,
        endpoint: 'https://fcm.googleapis.com/fcm/send/b',
        origin: null,
      }),
    ]
    const { db } = createDb(subscriptions)

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
      'https://pr-999-besidka.chernenko.workers.dev',
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
      push: expect.objectContaining({
        subscriptionCount: 2,
        totalSubscriptionCount: 2,
      }),
    }))
  })

  it('sends to every subscription when no target origin is provided', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const subscriptions = [
      createSubscription({
        id: 1,
        endpoint: 'https://fcm.googleapis.com/fcm/send/a',
        origin: 'https://pr-291-besidka.chernenko.workers.dev',
      }),
      createSubscription({
        id: 2,
        endpoint: 'https://fcm.googleapis.com/fcm/send/b',
        origin: 'https://pr-292-besidka.chernenko.workers.dev',
      }),
    ]
    const { db } = createDb(subscriptions)

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('never logs the subscription endpoint or encryption keys', async () => {
    const { sendPushNotificationToUser } = await importPushUtils()
    const { db } = createDb([createSubscription({
      endpoint: 'https://fcm.googleapis.com/fcm/send/secret-capability-url',
      p256dhKey: 'super-secret-p256dh',
      authKey: 'super-secret-auth',
    })])

    await sendPushNotificationToUser(
      db as any,
      1,
      { title: 't', body: 'b', url: '/chats/1' },
      configuredVapid,
      waitUntilMock,
    )

    const loggedPayloads = [
      ...mocks.loggerSet.mock.calls.flat(),
      ...mocks.loggerEmit.mock.calls.flat(),
    ]
    const serializedPayloads = JSON.stringify(loggedPayloads)

    expect(serializedPayloads).not.toContain('secret-capability-url')
    expect(serializedPayloads).not.toContain('super-secret-p256dh')
    expect(serializedPayloads).not.toContain('super-secret-auth')
  })

  describe('devices in use', () => {
    const now = new Date('2026-12-25T12:00:00Z')
    const phoneEndpoint = 'https://web.push.apple.com/phone'
    const laptopEndpoint = 'https://fcm.googleapis.com/fcm/send/laptop'

    function secondsAgo(seconds: number) {
      return new Date(now.getTime() - seconds * 1000)
    }

    function expectSkippedActive(count: number) {
      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        attributes: { push: { failures: [], skippedActive: count } },
      }))
    }

    function sentEndpoints() {
      return fetchMock.mock.calls.map(([endpoint]) => endpoint)
    }

    beforeEach(() => {
      vi.useFakeTimers({ now })
      mocks.holdPushNotice.mockReset()
      mocks.holdPushNotice.mockImplementation(
        async (_db, _userId, subscriptionId: number) => subscriptionId * 100,
      )
      mocks.takeBackPushNotice.mockReset()
      mocks.takeBackPushNotice.mockResolvedValue(true)
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    async function startSend(
      subscriptions: ReturnType<typeof createSubscription>[],
      delivery: { skipActiveDevices?: boolean } = { skipActiveDevices: true },
    ) {
      const { sendPushNotificationToUser } = await importPushUtils()
      const { db } = createDb(subscriptions)
      const outcomes = sendPushNotificationToUser(
        db as any,
        1,
        { title: 't', body: 'b', url: '/chats/1' },
        configuredVapid,
        waitUntilMock,
        undefined,
        delivery,
      )

      await vi.advanceTimersByTimeAsync(0)

      return { db, outcomes }
    }

    it('sends nothing to a device whose page took the notice', async () => {
      mocks.takeBackPushNotice.mockResolvedValue(false)

      const { db, outcomes } = await startSend([
        createSubscription({
          id: 3,
          endpoint: phoneEndpoint,
          lastSeenAt: secondsAgo(5),
        }),
      ])

      expect(mocks.holdPushNotice).toHaveBeenCalledExactlyOnceWith(
        db,
        1,
        3,
        { title: 't', body: 'b', url: '/chats/1' },
      )

      await vi.advanceTimersByTimeAsync(15_000)

      expect(await outcomes).toMatchObject({ sent: 0 })
      expect(mocks.takeBackPushNotice).toHaveBeenCalledExactlyOnceWith(db, 300)
      expectSkippedActive(1)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('sends late to a device that stopped reporting', async () => {
      const { outcomes } = await startSend([
        createSubscription({
          endpoint: phoneEndpoint,
          lastSeenAt: secondsAgo(5),
        }),
      ])

      await vi.advanceTimersByTimeAsync(14_999)
      expect(fetchMock).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)

      expect(await outcomes).toMatchObject({ sent: 1 })
      expectSkippedActive(0)
      expect(sentEndpoints()).toEqual([phoneEndpoint])
    })

    it('sends at once to the devices that are not in use', async () => {
      mocks.takeBackPushNotice.mockResolvedValue(false)

      const { outcomes } = await startSend([
        createSubscription({
          id: 1,
          endpoint: phoneEndpoint,
          lastSeenAt: secondsAgo(1),
        }),
        createSubscription({
          id: 2,
          endpoint: laptopEndpoint,
          lastSeenAt: secondsAgo(20),
        }),
      ])

      expect(sentEndpoints()).toEqual([laptopEndpoint])
      expect(mocks.holdPushNotice).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(20_000)

      expect(await outcomes).toMatchObject({ sent: 1 })
      expectSkippedActive(1)
      expect(sentEndpoints()).toEqual([laptopEndpoint])
    })

    it('does not make a device that left wait for one in use', async () => {
      mocks.takeBackPushNotice.mockImplementation(
        async (_db, noticeId: number) => noticeId === 200,
      )

      const { outcomes } = await startSend([
        createSubscription({
          id: 1,
          endpoint: laptopEndpoint,
          lastSeenAt: now,
        }),
        createSubscription({
          id: 2,
          endpoint: phoneEndpoint,
          lastSeenAt: secondsAgo(14),
        }),
      ])

      await vi.advanceTimersByTimeAsync(6_000)
      expect(sentEndpoints()).toEqual([phoneEndpoint])

      await vi.advanceTimersByTimeAsync(14_000)

      expect(await outcomes).toMatchObject({ sent: 1 })
      expectSkippedActive(1)
    })

    it('never waits longer than the waitUntil budget allows', async () => {
      const { outcomes } = await startSend([
        createSubscription({ lastSeenAt: now }),
      ])

      await vi.advanceTimersByTimeAsync(20_000)

      expect(await outcomes).toMatchObject({ sent: 1 })
    })

    it('sends at once when the notice cannot be stored', async () => {
      mocks.holdPushNotice.mockRejectedValue(new Error('database is down'))

      const { outcomes } = await startSend([
        createSubscription({ lastSeenAt: secondsAgo(1) }),
      ])

      expect(await outcomes).toMatchObject({ sent: 1 })
      expectSkippedActive(0)
    })

    it('sends to a device in use unless the caller asks to skip it', async () => {
      const { outcomes } = await startSend([
        createSubscription({
          endpoint: phoneEndpoint,
          lastSeenAt: secondsAgo(1),
        }),
      ], {})

      expect(await outcomes).toMatchObject({ sent: 1 })
      expect(mocks.holdPushNotice).not.toHaveBeenCalled()
      expectSkippedActive(0)
      expect(sentEndpoints()).toEqual([phoneEndpoint])
    })
  })
})
