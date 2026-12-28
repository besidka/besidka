import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MemoryEntry } from '#shared/types/memory.d'
import { encodePublicId } from '~~/server/utils/custom-db-types'

const mocks = vi.hoisted(() => {
  return {
    createMemoryEntry: vi.fn(),
    updateMemoryEntry: vi.fn(),
    deleteMemoryEntry: vi.fn(),
    listMemoryEntries: vi.fn(),
    resetMemoryEntries: vi.fn(),
    deleteExtractedMemoryEntries: vi.fn(),
    clearBackfillWindow: vi.fn(),
    resolveMemoryJevChecker: vi.fn(),
    enforceMemoryRateLimit: vi.fn(),
    resolveMcpOpenProject: vi.fn(),
    entryRows: [] as { id: string }[],
    logger: { set: vi.fn() },
    db: {
      select: () => ({
        from: () => ({
          where: () => ({ limit: async () => mocks.entryRows }),
        }),
      }),
    } as unknown as ReturnType<typeof useDb>,
  }
})

vi.mock('~~/server/utils/memory/entries', () => {
  return {
    createMemoryEntry: mocks.createMemoryEntry,
    updateMemoryEntry: mocks.updateMemoryEntry,
    deleteMemoryEntry: mocks.deleteMemoryEntry,
    listMemoryEntries: mocks.listMemoryEntries,
    resetMemoryEntries: mocks.resetMemoryEntries,
    deleteExtractedMemoryEntries: mocks.deleteExtractedMemoryEntries,
  }
})

vi.mock('~~/server/utils/memory/backfill', () => {
  return { clearBackfillWindow: mocks.clearBackfillWindow }
})

vi.mock('~~/server/utils/memory/jev-check', () => {
  return { resolveMemoryJevChecker: mocks.resolveMemoryJevChecker }
})

vi.mock('~~/server/utils/memory/rate-limit', () => {
  return { enforceMemoryRateLimit: mocks.enforceMemoryRateLimit }
})

vi.mock('~~/server/utils/mcp/private/projects', () => {
  return { resolveMcpOpenProject: mocks.resolveMcpOpenProject }
})

const ENTRY_ID = encodePublicId(1)

const {
  MCP_MEMORY_COMPLIANCE_ORIGIN,
  addMcpMemory,
  deleteMcpMemory,
  listMcpMemory,
  resetMcpMemory,
  updateMcpMemory,
} = await import('~~/server/utils/mcp/private/memory')

function memoryEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: ENTRY_ID,
    projectId: null,
    organizationId: null,
    category: 'preferences',
    slug: 'tea',
    title: 'Tea',
    description: 'Prefers green tea',
    body: 'Prefers green tea without sugar.',
    sensitivity: 'none',
    sensitiveCategory: null,
    origin: 'user',
    sourceChatIds: [],
    sourceMessageId: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    lastUsedAt: null,
    ...overrides,
  }
}

describe('mcp memory tools', () => {
  beforeEach(() => {
    for (const mock of [
      mocks.createMemoryEntry,
      mocks.updateMemoryEntry,
      mocks.deleteMemoryEntry,
      mocks.listMemoryEntries,
      mocks.resetMemoryEntries,
      mocks.deleteExtractedMemoryEntries,
      mocks.clearBackfillWindow,
      mocks.resolveMemoryJevChecker,
      mocks.enforceMemoryRateLimit,
      mocks.resolveMcpOpenProject,
    ]) {
      mock.mockReset()
    }

    mocks.resolveMemoryJevChecker.mockResolvedValue(null)
    mocks.entryRows = [{ id: ENTRY_ID }]
  })

  it('creates through the compliance-gated createMemoryEntry', async () => {
    mocks.createMemoryEntry.mockResolvedValue(memoryEntry())

    const result = await addMcpMemory(mocks.db, 3, null, {
      category: 'preferences',
      title: 'Tea',
      description: 'Prefers green tea',
      body: 'Prefers green tea without sugar.',
    }, mocks.logger)

    expect(mocks.enforceMemoryRateLimit).toHaveBeenCalledWith('write', 3)
    expect(mocks.createMemoryEntry).toHaveBeenCalledWith(
      {
        db: mocks.db,
        userId: 3,
        spaceId: null,
        logger: mocks.logger,
        jev: null,
      },
      {
        input: {
          projectId: null,
          category: 'preferences',
          title: 'Tea',
          description: 'Prefers green tea',
          body: 'Prefers green tea without sugar.',
        },
        origin: 'user',
        complianceOrigin: MCP_MEMORY_COMPLIANCE_ORIGIN,
      },
    )
    expect(result).not.toHaveProperty('sensitivity')
    expect(result).toMatchObject({ id: ENTRY_ID, origin: 'user' })
  })

  it('passes the compliance refusal through unchanged', async () => {
    mocks.createMemoryEntry.mockRejectedValue(Object.assign(
      new Error('Sensitive topics are not saved to memory.'),
      { status: 422 },
    ))

    await expect(addMcpMemory(mocks.db, 3, null, {
      category: 'profile',
      title: 'Health',
      description: 'Health detail',
      body: 'Health detail',
    }, mocks.logger)).rejects.toMatchObject({ status: 422 })
  })

  it('updates only the fields that were sent', async () => {
    mocks.updateMemoryEntry.mockResolvedValue({
      entry: memoryEntry({ title: 'Green tea' }),
      previous: memoryEntry(),
    })

    await updateMcpMemory(mocks.db, 3, null, {
      id: ENTRY_ID,
      title: 'Green tea',
      body: undefined,
    }, mocks.logger)

    expect(mocks.updateMemoryEntry).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 3 }),
      {
        id: ENTRY_ID,
        onlyInSpaceId: null,
        patch: { title: 'Green tea' },
        origin: 'user',
        complianceOrigin: MCP_MEMORY_COMPLIANCE_ORIGIN,
      },
    )
  })

  it('never touches an entry of another space', async () => {
    mocks.entryRows = []

    await expect(updateMcpMemory(mocks.db, 3, null, {
      id: ENTRY_ID,
      title: 'Green tea',
    }, mocks.logger)).rejects.toMatchObject({ status: 404 })
    await expect(deleteMcpMemory(mocks.db, 3, null, { id: ENTRY_ID }))
      .rejects.toMatchObject({ status: 404 })
    expect(mocks.updateMemoryEntry).not.toHaveBeenCalled()
    expect(mocks.deleteMemoryEntry).not.toHaveBeenCalled()
  })

  it('reads and resets only the memory of the space of the chat', async () => {
    mocks.listMemoryEntries.mockResolvedValue([])
    mocks.resetMemoryEntries.mockResolvedValue(1)

    await listMcpMemory(mocks.db, 3, 5, {})
    await resetMcpMemory(mocks.db, 3, 5, { scope: 'all', confirm: true })

    expect(mocks.listMemoryEntries).toHaveBeenCalledWith({
      db: mocks.db,
      userId: 3,
      scope: { kind: 'account', spaceId: 5 },
    })
    expect(mocks.clearBackfillWindow)
      .toHaveBeenCalledWith({ userId: 3, spaceId: 5, db: mocks.db })
    expect(mocks.resetMemoryEntries).toHaveBeenCalledWith({
      db: mocks.db,
      userId: 3,
      scope: { kind: 'all', spaceId: 5 },
    })
  })

  it('refuses an empty update without writing', async () => {
    await expect(updateMcpMemory(
      mocks.db,
      3,
      null,
      { id: ENTRY_ID },
      mocks.logger,
    ))
      .rejects.toMatchObject({ status: 400 })
    expect(mocks.enforceMemoryRateLimit).not.toHaveBeenCalled()
    expect(mocks.updateMemoryEntry).not.toHaveBeenCalled()
  })

  it('answers 404 when deleting an unknown entry', async () => {
    mocks.deleteMemoryEntry.mockResolvedValue(null)

    await expect(deleteMcpMemory(mocks.db, 3, null, { id: 'nope' })).rejects
      .toMatchObject({ status: 404 })
  })

  it('lists the account or one project', async () => {
    mocks.listMemoryEntries.mockResolvedValue([memoryEntry()])

    await expect(listMcpMemory(mocks.db, 3, null, {})).resolves.toMatchObject({
      scope: 'account',
      entries: [{ id: ENTRY_ID }],
    })
    expect(mocks.listMemoryEntries).toHaveBeenLastCalledWith({
      db: mocks.db,
      userId: 3,
      scope: { kind: 'account', spaceId: null },
    })

    await listMcpMemory(mocks.db, 3, null, { projectId: 'proj1' })

    expect(mocks.listMemoryEntries).toHaveBeenLastCalledWith({
      db: mocks.db,
      userId: 3,
      scope: { kind: 'project', projectId: 'proj1' },
    })
  })

  it('lists every scope and an explicit account or project scope',
    async () => {
      mocks.listMemoryEntries.mockResolvedValue([])

      await listMcpMemory(mocks.db, 3, null, { scope: 'all' })

      expect(mocks.listMemoryEntries).toHaveBeenLastCalledWith({
        db: mocks.db,
        userId: 3,
        scope: { kind: 'all', spaceId: null },
      })

      await listMcpMemory(mocks.db, 3, null, { scope: 'account' })

      expect(mocks.listMemoryEntries).toHaveBeenLastCalledWith({
        db: mocks.db,
        userId: 3,
        scope: { kind: 'account', spaceId: null },
      })

      await expect(listMcpMemory(mocks.db, 3, null, {
        scope: 'project',
        projectId: 'proj1',
      })).resolves.toMatchObject({ scope: 'project', projectId: 'proj1' })
    })

  it('refuses a project scope without a project and a project with '
    + 'another scope', async () => {
    mocks.listMemoryEntries.mockReset()

    await expect(listMcpMemory(mocks.db, 3, null, { scope: 'project' }))
      .rejects.toMatchObject({ status: 400 })
    await expect(listMcpMemory(mocks.db, 3, null, {
      scope: 'all',
      projectId: 'proj1',
    })).rejects.toMatchObject({ status: 400 })
    expect(mocks.listMemoryEntries).not.toHaveBeenCalled()
  })

  describe('resetMcpMemory', () => {
    it('resets the account scope and clears the backfill window',
      async () => {
        mocks.resetMemoryEntries.mockResolvedValue(5)

        await expect(resetMcpMemory(mocks.db, 3, null, {
          scope: 'account',
          confirm: true,
        })).resolves.toEqual({ deleted: 5 })
        expect(mocks.enforceMemoryRateLimit).toHaveBeenCalledWith('write', 3)
        expect(mocks.clearBackfillWindow)
          .toHaveBeenCalledWith({ userId: 3, spaceId: null, db: mocks.db })
        expect(mocks.resetMemoryEntries).toHaveBeenCalledWith({
          db: mocks.db,
          userId: 3,
          scope: { kind: 'account', spaceId: null },
        })
        expect(mocks.deleteExtractedMemoryEntries).not.toHaveBeenCalled()
      })

    it('resets everything for the all scope', async () => {
      mocks.resetMemoryEntries.mockResolvedValue(9)

      await expect(resetMcpMemory(mocks.db, 3, null, {
        scope: 'all',
        confirm: true,
      })).resolves.toEqual({ deleted: 9 })
      expect(mocks.clearBackfillWindow).toHaveBeenCalledTimes(1)
      expect(mocks.resetMemoryEntries).toHaveBeenCalledWith({
        db: mocks.db,
        userId: 3,
        scope: { kind: 'all', spaceId: null },
      })
    })

    it('resets one project without touching the backfill window',
      async () => {
        mocks.resetMemoryEntries.mockResolvedValue(2)

        await expect(resetMcpMemory(mocks.db, 3, null, {
          scope: 'project',
          projectId: 'proj1',
          confirm: true,
        })).resolves.toEqual({ deleted: 2 })
        expect(mocks.clearBackfillWindow).not.toHaveBeenCalled()
        expect(mocks.resetMemoryEntries).toHaveBeenCalledWith({
          db: mocks.db,
          userId: 3,
          scope: { kind: 'project', projectId: 'proj1' },
        })
      })

    it('deletes only generated entries with onlyGenerated', async () => {
      mocks.deleteExtractedMemoryEntries.mockResolvedValue(7)

      await expect(resetMcpMemory(mocks.db, 3, null, {
        scope: 'all',
        onlyGenerated: true,
        confirm: true,
      })).resolves.toEqual({ deleted: 7 })
      expect(mocks.deleteExtractedMemoryEntries)
        .toHaveBeenCalledWith({ db: mocks.db, userId: 3, spaceId: null })
      expect(mocks.resetMemoryEntries).not.toHaveBeenCalled()
      expect(mocks.clearBackfillWindow).not.toHaveBeenCalled()
    })

    it('refuses without confirm true and deletes nothing', async () => {
      await expect(resetMcpMemory(mocks.db, 3, null, {
        scope: 'all',
        confirm: false,
      })).rejects.toMatchObject({ status: 400 })
      expect(mocks.enforceMemoryRateLimit).not.toHaveBeenCalled()
      expect(mocks.resetMemoryEntries).not.toHaveBeenCalled()
      expect(mocks.clearBackfillWindow).not.toHaveBeenCalled()
    })

    it('refuses invalid scope combinations', async () => {
      const invalidInputs = [
        { scope: 'project' as const },
        { scope: 'account' as const, projectId: 'proj1' },
        { scope: 'all' as const, projectId: 'proj1' },
        { scope: 'account' as const, onlyGenerated: true },
        {
          scope: 'project' as const,
          projectId: 'proj1',
          onlyGenerated: true,
        },
      ]

      for (const input of invalidInputs) {
        await expect(resetMcpMemory(mocks.db, 3, null, {
          ...input,
          confirm: true,
        })).rejects.toMatchObject({ status: 400 })
      }

      expect(mocks.resetMemoryEntries).not.toHaveBeenCalled()
      expect(mocks.deleteExtractedMemoryEntries).not.toHaveBeenCalled()
      expect(mocks.clearBackfillWindow).not.toHaveBeenCalled()
    })

    it('passes a foreign project 404 through', async () => {
      mocks.resetMemoryEntries.mockRejectedValue(
        Object.assign(new Error('Project not found'), { status: 404 }),
      )

      await expect(resetMcpMemory(mocks.db, 3, null, {
        scope: 'project',
        projectId: 'foreign',
        confirm: true,
      })).rejects.toMatchObject({ status: 404 })
    })

    it('stops at the write rate limit', async () => {
      mocks.enforceMemoryRateLimit.mockRejectedValue(
        Object.assign(new Error('Too many'), { status: 429 }),
      )

      await expect(resetMcpMemory(mocks.db, 3, null, {
        scope: 'all',
        confirm: true,
      })).rejects.toMatchObject({ status: 429 })
      expect(mocks.resetMemoryEntries).not.toHaveBeenCalled()
    })
  })
})
