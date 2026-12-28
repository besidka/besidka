import type { UIMessage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import { redactMemoryToolPartsForPersistence } from '~~/server/utils/memory/persist-redaction'
import { createChatSearchBudget } from '~~/server/utils/memory/tools/chat-search-budget'
import { getMemoryTools } from '~~/server/utils/memory/tools/memory-tools'
import {
  MEMORY_TEXT_NOT_LOADED_NOTE,
  MEMORY_TEXT_UNAVAILABLE_NOTE,
  loadResumedMemoryResults,
} from '~~/server/utils/memory/tools/resumed-results'
import { buildResumedAssistantMessages } from '~~/server/utils/tool-approval/continuation'
import { createMemoryTestDb } from '../../../../setup/helpers/memory-db'
import { createApprovalState } from '~~/server/utils/tool-approval/state'

const OWNER = 1
const STRANGER = 2
const PROJECT_ID = 7
const BODY = 'Works with Node.js 26 at a bank.'

interface ExecutableTool {
  execute: (input: unknown, options: unknown) => Promise<unknown>
}

describe('loadResumedMemoryResults (BES-635)', () => {
  let testDb: ReturnType<typeof createMemoryTestDb>
  const logger = { set: vi.fn() }

  beforeEach(() => {
    testDb = createMemoryTestDb()
    logger.set.mockClear()
    testDb.insertProject({ id: PROJECT_ID, userId: OWNER })
    testDb.insertEntry({
      id: 1,
      userId: OWNER,
      slug: 'work',
      title: 'Work',
      body: BODY,
    })
  })

  afterEach(() => {
    testDb.close()
  })

  async function storeCall(toolName: 'memory_read' | 'memory_list') {
    const { tools } = getMemoryTools({
      db: testDb.db,
      userId: OWNER,
      organizationId: null,
      chatId: encodePublicId(500),
      projectId: null,
      useAccountMemory: null,
      sourceMessageId: null,
      userMessageText: null,
      budget: createChatSearchBudget(createApprovalState()),
    })
    const input = toolName === 'memory_read' ? { id: encodePublicId(1) } : {}
    const output = await (tools as Record<string, ExecutableTool>)[toolName]!
      .execute(input, { toolCallId: 'call', messages: [] })
    const parts = redactMemoryToolPartsForPersistence([{
      type: `tool-${toolName}`,
      toolCallId: `call-${toolName}`,
      state: 'output-available',
      input,
      output,
    }] as unknown as UIMessage['parts'])

    expect(JSON.stringify(parts)).not.toContain(BODY)

    return parts
  }

  async function load(
    parts: readonly unknown[],
    overrides: Partial<Parameters<typeof loadResumedMemoryResults>[0]> = {},
  ) {
    return await loadResumedMemoryResults({
      db: testDb.db,
      userId: OWNER,
      organizationId: null,
      projectId: null,
      projectDisabled: false,
      useAccountMemory: null,
      isMemoryOn: true,
      parts,
      logger,
      ...overrides,
    })
  }

  it.each(['memory_read', 'memory_list'] as const)(
    'gives the model the text of %s back and stores none',
    async (toolName) => {
      const parts = await storeCall(toolName)
      const messages = buildResumedAssistantMessages({
        messageId: 'message',
        parts,
        decisions: [],
        stashedResults: await load(parts),
      })

      expect(JSON.stringify(messages.modelMessage)).toContain(BODY)
      expect(JSON.stringify(messages.storedMessage)).not.toContain(BODY)
      expect(JSON.stringify(logger.set.mock.calls)).not.toContain(BODY)
    },
  )

  it('says that a removed entry is gone', async () => {
    const parts = await storeCall('memory_read')

    testDb.sqlite.prepare('delete from memory_entries').run()

    expect((await load(parts)).get('call-memory_read')?.output)
      .toMatchObject({
        entry: { title: 'Work', note: MEMORY_TEXT_UNAVAILABLE_NOTE },
      })
  })

  it.each([
    ['memory is off', { isMemoryOn: false }],
    ['the user is another one', { userId: STRANGER }],
    ['the project keeps to its own memory', {
      projectId: encodePublicId(PROJECT_ID),
      useAccountMemory: false,
    }],
  ])('never reads the text when %s', async (_label, overrides) => {
    const parts = await storeCall('memory_read')
    const results = await load(parts, overrides)
    const serialized = JSON.stringify([...results.values()])

    expect(serialized).not.toContain(BODY)
    expect(serialized).toContain(MEMORY_TEXT_UNAVAILABLE_NOTE)
  })

  it('hides an entry that became special-category data', async () => {
    const parts = await storeCall('memory_list')

    testDb.sqlite
      .prepare('update memory_entries set sensitivity = \'special\'')
      .run()

    expect(JSON.stringify([...(await load(parts)).values()]))
      .not.toContain(BODY)
  })

  it('goes on with a note when memory cannot be read', async () => {
    const parts = await storeCall('memory_read')
    const results = await load(parts, {
      db: {} as Parameters<typeof loadResumedMemoryResults>[0]['db'],
    })

    expect(results.get('call-memory_read')?.output).toMatchObject({
      entry: { note: MEMORY_TEXT_NOT_LOADED_NOTE },
    })
  })

  it('leaves other tools and failed calls alone and reads nothing', async () => {
    const results = await load([
      { type: 'text', text: 'Hi' },
      {
        type: 'tool-memory_read',
        toolCallId: 'failed',
        state: 'output-error',
        errorText: 'No entry.',
      },
      {
        type: 'tool-other',
        toolCallId: 'other',
        state: 'output-available',
        output: { entry: { id: 'x' } },
      },
    ], { db: {} as Parameters<typeof loadResumedMemoryResults>[0]['db'] })

    expect(results.size).toBe(0)
    expect(logger.set).not.toHaveBeenCalled()
  })
})
