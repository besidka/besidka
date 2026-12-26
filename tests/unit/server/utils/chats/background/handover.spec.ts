import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKGROUND_STOP_CHECK_MS,
  HANDOVER_DEADLINE_MS,
  createChatHandover,
} from '~~/server/utils/chats/background/handover'
import type { ChatBackgroundRound } from '~~/server/utils/chats/background/context'

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  update: vi.fn(),
  isActive: vi.fn(),
}))

vi.mock('~~/server/utils/chats/background/start', () => ({
  startBackgroundRun: mocks.start,
}))

vi.mock('~~/server/utils/chats/background/runs', () => ({
  updateBackgroundRun: mocks.update,
  isBackgroundRunStillActive: mocks.isActive,
}))

describe('createChatHandover', () => {
  const abort = vi.fn()
  const db = {}

  function create(background: ChatBackgroundRound | null = null) {
    return createChatHandover({
      db: db as never,
      background,
      start: { chatId: 'chat-1' } as never,
      abort,
      logger: { set: vi.fn() },
    })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    abort.mockReset()
    mocks.start.mockReset().mockResolvedValue('run-1')
    mocks.update.mockReset().mockResolvedValue(true)
    mocks.isActive.mockReset().mockResolvedValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('gives the running step a short time, then cuts it', async () => {
    const handover = create()

    expect(handover.shouldPause()).toBe(false)
    expect(await handover.request()).toBe(true)
    expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({
      chatId: 'chat-1',
      origin: 'disconnect',
      startCostUsd: null,
    }))
    expect(handover.shouldPause()).toBe(true)
    expect(handover.isFollowed()).toBe(true)

    vi.advanceTimersByTime(HANDOVER_DEADLINE_MS - 1)
    expect(abort).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(abort).toHaveBeenCalledExactlyOnceWith('background-handover')
    expect(handover.isCut()).toBe(true)
  })

  it('ends the reply when nothing may go on', async () => {
    mocks.start.mockResolvedValue(null)

    const handover = create()

    expect(await handover.request()).toBe(false)
    expect(handover.shouldPause()).toBe(false)
    expect(handover.isFollowed()).toBe(false)

    vi.advanceTimersByTime(HANDOVER_DEADLINE_MS)
    expect(abort).not.toHaveBeenCalled()
  })

  it('opens the next round only after the reply is stored', async () => {
    const handover = create()

    await handover.request()
    expect(mocks.update).not.toHaveBeenCalled()

    await handover.settle({ continues: true, costUsd: 0.4 })

    expect(mocks.update).toHaveBeenCalledWith(db, 'run-1', ['handover'], {
      status: 'waiting',
      readyAt: expect.any(Date),
      startCostUsd: 0.4,
    })
    expect(mocks.start).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(HANDOVER_DEADLINE_MS)
    expect(abort).not.toHaveBeenCalled()
  })

  it('follows a round that ended with more to do', async () => {
    await create().settle({ continues: true, costUsd: 0.1 })

    expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({
      origin: 'round-end',
      startCostUsd: 0.1,
    }))

    mocks.start.mockClear()
    await create().settle({ continues: false, costUsd: 0.1 })

    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('refuses a page that left after the reply was stored', async () => {
    const handover = create()

    await handover.settle({ continues: false, costUsd: null })

    expect(await handover.request()).toBe(false)
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('cuts a background round after a Stop and starts no other run',
    async () => {
      const handover = create({
        id: 'run-1',
        endedRunIds: [],
        costLimitUsd: 2,
        spentUsd: 0,
      })

      await vi.advanceTimersByTimeAsync(BACKGROUND_STOP_CHECK_MS)
      expect(abort).not.toHaveBeenCalled()

      mocks.isActive.mockResolvedValue(false)
      await vi.advanceTimersByTimeAsync(BACKGROUND_STOP_CHECK_MS)
      expect(abort).toHaveBeenCalledOnce()

      await handover.settle({ continues: true, costUsd: 0.1 })
      expect(mocks.start).not.toHaveBeenCalled()
    })
})
