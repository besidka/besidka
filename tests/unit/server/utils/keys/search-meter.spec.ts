import type { FormattedTools } from '~~/server/types/tools.d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import {
  meterSearchTools,
  SEARCH_USAGE_MODEL,
} from '~~/server/utils/keys/search-meter'

const recordKeyUsage = vi.hoisted(() => vi.fn())
const recordKeyError = vi.hoisted(() => vi.fn())

vi.mock('~~/server/utils/keys/usage', () => ({
  recordKeyUsage, recordKeyError,
}))

const scope = spaceKeyScope(7, 3, 'chat')

function buildTools(execute: () => Promise<unknown>): FormattedTools {
  return { tools: { web_search: { execute } } } as unknown as FormattedTools
}

function run(formatted: FormattedTools) {
  return formatted.tools!.web_search!.execute({ query: 'x' }, {})
}

describe('meterSearchTools', () => {
  beforeEach(() => {
    recordKeyUsage.mockReset()
    recordKeyError.mockReset()
    vi.stubGlobal('useRuntimeConfig', () => ({
      public: { braveSearchCostPerThousandUsd: '5' },
    }))
  })

  it('leaves the tools of a person\'s own key alone', () => {
    const tools = buildTools(vi.fn())

    expect(meterSearchTools(tools, {
      scope, key: { provider: 'exa', owner: { type: 'user', id: 7 } },
    })).toBe(tools)
  })

  it('records the cost that Exa reports', async () => {
    const output = { results: [], costDollars: 0.012 }

    expect(await run(meterSearchTools(buildTools(async () => output), {
      scope, key: { provider: 'exa', owner: { type: 'organization', id: 3 } },
    }))).toBe(output)
    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith({
      scope,
      provider: 'exa',
      ownerType: 'organization',
      feature: 'web-search',
      model: SEARCH_USAGE_MODEL,
      cost: 0.012,
    })
  })

  it('counts a search that is not billed as free', async () => {
    await run(meterSearchTools(buildTools(async () => ({ billable: false })), {
      scope,
      key: { provider: 'deepseek', owner: { type: 'organization', id: 3 } },
    }))

    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cost: 0 }),
    )
  })

  it('counts no cost for a search that failed, only the error', async () => {
    const exception = new Error('no')

    await expect(run(meterSearchTools(buildTools(async () => {
      throw exception
    }), {
      scope, key: { provider: 'brave', owner: { type: 'organization', id: 3 } },
    }))).rejects.toBe(exception)
    expect(recordKeyUsage).not.toHaveBeenCalled()
    expect(recordKeyError).toHaveBeenCalledExactlyOnceWith({
      scope,
      provider: 'brave',
      ownerType: 'organization',
      feature: 'web-search',
      model: SEARCH_USAGE_MODEL,
    }, exception)
  })
})
