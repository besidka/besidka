import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  authWithScopes,
  parseToolResult,
  registerChatToolContractTests,
  stubMcpToolGlobals,
} from './chat-tool-contract'
import type { McpToolShape } from './chat-tool-contract'

const mocks = vi.hoisted(() => {
  return {
    logger: { set: vi.fn(), error: vi.fn() },
    enforceMcpToolRateLimit: vi.fn(),
    requireMcpLegalConsent: vi.fn(),
    listMcpResearchJobs: vi.fn(),
    getMcpResearchJob: vi.fn(),
    cancelMcpResearchJob: vi.fn(),
  }
})

vi.mock('nitropack/runtime', () => {
  return {
    defineCachedFunction: vi.fn(),
    useNitroApp: vi.fn(),
    useStorage: vi.fn(),
  }
})

vi.mock('~~/server/utils/logging/request-logger', () => {
  return { useRequestLogger: () => mocks.logger }
})

vi.mock('~~/server/utils/mcp/auth', () => {
  return { resolveMcpSiteUrl: () => 'https://besidka.com' }
})

vi.mock('~~/server/utils/mcp/private-access', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/mcp/private-access')
  >()

  return {
    ...original,
    enforceMcpToolRateLimit: mocks.enforceMcpToolRateLimit,
    requireMcpLegalConsent: mocks.requireMcpLegalConsent,
  }
})

vi.mock('~~/server/utils/mcp/private/research', () => {
  return {
    MCP_RESEARCH_LIST_MAX_LIMIT: 50,
    MCP_RESEARCH_STATUSES: [
      'pending', 'running', 'completed', 'failed', 'cancelled',
    ],
    listMcpResearchJobs: mocks.listMcpResearchJobs,
    getMcpResearchJob: mocks.getMcpResearchJob,
    cancelMcpResearchJob: mocks.cancelMcpResearchJob,
  }
})

const JOB = { jobId: 'job-1', status: 'running' }
const READ_ANNOTATIONS = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: false,
}

function createLoader(
  load: () => Promise<{ default: unknown }>,
) {
  return async (context: Record<string, unknown>) => {
    stubMcpToolGlobals(context)
    vi.stubGlobal('useKV', () => ({ marker: 'kv' }))

    return (await load()).default as McpToolShape
  }
}

const loadList = createLoader(() => {
  return import('~~/server/mcp/tools/list-research-jobs')
})
const loadGet = createLoader(() => {
  return import('~~/server/mcp/tools/get-research-job')
})
const loadCancel = createLoader(() => {
  return import('~~/server/mcp/tools/cancel-research-job')
})
const domainContext = expect.objectContaining({
  db: { marker: 'db' },
  kv: { marker: 'kv' },
  userId: 42,
})

beforeEach(() => {
  mocks.logger.set.mockReset()
  mocks.enforceMcpToolRateLimit.mockReset()
  mocks.requireMcpLegalConsent.mockReset()
  mocks.listMcpResearchJobs.mockReset()
    .mockResolvedValue({ jobs: [JOB], nextCursor: null })
  mocks.getMcpResearchJob.mockReset().mockResolvedValue(JOB)
  mocks.cancelMcpResearchJob.mockReset().mockResolvedValue({
    job: { ...JOB, status: 'cancelled' },
    cancelled: true,
  })
})

describe('list_research_jobs tool', () => {
  registerChatToolContractTests({
    name: 'list_research_jobs',
    scope: 'chats:read',
    annotations: READ_ANNOTATIONS,
    descriptionIncludes: ['no tool can start it'],
    validInput: {},
    mocks,
    domainMock: mocks.listMcpResearchJobs,
    load: loadList,
  })

  it('passes the filters and logs only the count', async () => {
    const tool = await loadList({ mcpAuth: authWithScopes(['chats:read']) })
    const input = { status: 'running', limit: 5 }

    expect(parseToolResult(await tool.handler(input)))
      .toEqual({ jobs: [JOB], nextCursor: null })
    expect(mocks.listMcpResearchJobs)
      .toHaveBeenCalledWith(domainContext, input)
    expect(mocks.logger.set).toHaveBeenCalledWith({ mcp: { result_count: 1 } })
  })
})

describe('get_research_job tool', () => {
  registerChatToolContractTests({
    name: 'get_research_job',
    scope: 'chats:read',
    annotations: READ_ANNOTATIONS,
    descriptionIncludes: ['read the report with get_chat'],
    validInput: { jobId: 'job-1' },
    mocks,
    domainMock: mocks.getMcpResearchJob,
    load: loadGet,
  })

  it('returns the job and logs its id and state', async () => {
    const tool = await loadGet({ mcpAuth: authWithScopes(['chats:read']) })

    expect(parseToolResult(await tool.handler({ jobId: 'job-1' })))
      .toEqual(JOB)
    expect(mocks.logger.set).toHaveBeenCalledWith({
      mcp: { research_job_id: 'job-1', research_status: 'running' },
    })
  })
})

describe('cancel_research_job tool', () => {
  registerChatToolContractTests({
    name: 'cancel_research_job',
    scope: 'chats:write',
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    descriptionIncludes: ['ends without a report'],
    validInput: { jobId: 'job-1', confirm: true },
    mocks,
    domainMock: mocks.cancelMcpResearchJob,
    load: loadCancel,
  })

  it('needs the confirmation of the user', async () => {
    const { inputSchema } = await loadCancel({
      mcpAuth: authWithScopes(['chats:write']),
    })
    const input = z.object(inputSchema)

    expect(input.safeParse({ jobId: 'job-1', confirm: true }).success)
      .toBe(true)
    expect(input.safeParse({ jobId: 'job-1' }).success).toBe(false)
    expect(input.safeParse({ jobId: 'job-1', confirm: false }).success)
      .toBe(false)
  })
})
