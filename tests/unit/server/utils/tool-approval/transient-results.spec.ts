import { describe, expect, it, vi } from 'vitest'
import { TOOL_APPROVAL_PAYLOAD_MAX_BYTES } from '#shared/utils/tool-approval-policy'
import {
  SEARCH_TEXT_UNAVAILABLE_NOTE,
  redactSearchToolPartsForPersistence,
} from '~~/server/utils/search/persist-redaction'
import {
  putToolApprovalResults,
  toolApprovalResultIdOf,
  toolApprovalResultKey,
} from '~~/server/utils/tool-approval/kv'
import {
  buildTransientResultStash,
  deleteTransientResults,
  loadTransientResults,
} from '~~/server/utils/tool-approval/transient-results'

const OWNER = {
  userId: 7,
  chatPublicId: 'chat-search',
  messagePublicId: '01JABCDEFGHJKMNPQRSTVWXYZ0',
}

function createFakeKv() {
  const values = new Map<string, string>()

  return {
    values,
    put: vi.fn(async (key: string, value: string) => {
      values.set(key, value)
    }),
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    delete: vi.fn(async (key: string) => {
      values.delete(key)
    }),
  }
}

function searchPart(snippet: string, toolCallId = 'call-1') {
  return {
    type: 'tool-web_search_brave',
    toolCallId,
    state: 'output-available',
    input: { query: 'besidka' },
    output: {
      provider: 'brave',
      results: [{ title: 'A', url: 'https://a.test', snippet }],
    },
  }
}

function stored(parts: unknown[]): unknown[] {
  return redactSearchToolPartsForPersistence(parts as never)
}

async function resultKey(toolCallId = 'call-1') {
  return toolApprovalResultKey(
    await toolApprovalResultIdOf(OWNER.messagePublicId, toolCallId),
  )
}

describe('transient results of a paused reply', () => {
  it('gives the page text back for the stored references', async () => {
    const kv = createFakeKv()
    const logger = { set: vi.fn() }
    const parts = [searchPart('Page text.')]

    await putToolApprovalResults(
      kv as never,
      await buildTransientResultStash(OWNER, parts),
    )

    const results = await loadTransientResults({
      kv: kv as never,
      owner: OWNER,
      parts: stored(parts),
      logger,
    })

    expect(results.get('call-1')).toEqual({
      isError: false,
      output: parts[0]!.output,
    })
  })

  it('keeps nothing for stored references, other tools and an output over '
    + 'the limit', async () => {
    const entries = await buildTransientResultStash(OWNER, [
      ...stored([searchPart('Page text.')]),
      { ...searchPart('Page text.'), type: 'tool-web_search' },
      searchPart('x'.repeat(TOOL_APPROVAL_PAYLOAD_MAX_BYTES), 'call-big'),
    ])

    expect(entries).toEqual([])
  })

  it.each([
    ['missing', undefined],
    ['of another user', { userId: 8 }],
    ['of another chat', { chatPublicId: 'chat-other' }],
  ])('tells the model to search again when the record is %s',
    async (_label, owner) => {
      const kv = createFakeKv()
      const parts = [searchPart('Page text.')]

      if (owner) {
        await putToolApprovalResults(
          kv as never,
          await buildTransientResultStash({ ...OWNER, ...owner }, parts),
        )
      }

      const results = await loadTransientResults({
        kv: kv as never,
        owner: OWNER,
        parts: stored(parts),
        logger: { set: vi.fn() },
      })

      expect(results.get('call-1')?.output).toEqual({
        provider: 'brave',
        results: [{ title: 'A', url: 'https://a.test' }],
        notice: SEARCH_TEXT_UNAVAILABLE_NOTE,
      })
    })

  it('survives a KV read failure', async () => {
    const kv = createFakeKv()
    const logger = { set: vi.fn() }

    kv.get.mockRejectedValue(new Error('KV is down'))

    const results = await loadTransientResults({
      kv: kv as never,
      owner: OWNER,
      parts: stored([searchPart('Page text.')]),
      logger,
    })

    expect(JSON.stringify(results.get('call-1')))
      .toContain(SEARCH_TEXT_UNAVAILABLE_NOTE)
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        transientResults: expect.objectContaining({ calls: 1, failed: 1 }),
      },
    })
  })

  it('leaves a result stored before the redaction as it is', async () => {
    const kv = createFakeKv()
    const results = await loadTransientResults({
      kv: kv as never,
      owner: OWNER,
      parts: [searchPart('Page text.')],
      logger: { set: vi.fn() },
    })

    expect(results.size).toBe(0)
    expect(kv.get).not.toHaveBeenCalled()
  })

  it('deletes the records of the finished reply', async () => {
    const kv = createFakeKv()
    const parts = [searchPart('Page text.')]

    await putToolApprovalResults(
      kv as never,
      await buildTransientResultStash(OWNER, parts),
    )
    expect(kv.values.has(await resultKey())).toBe(true)

    await deleteTransientResults({
      kv: kv as never,
      messagePublicId: OWNER.messagePublicId,
      parts: stored(parts),
      logger: { set: vi.fn() },
    })

    expect(kv.values.has(await resultKey())).toBe(false)
  })
})
