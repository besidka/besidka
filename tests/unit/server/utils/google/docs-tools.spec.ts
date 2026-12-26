import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { z } from 'zod'
import {
  GOOGLE_DOCS_EDIT_TOOL_NAME,
  GOOGLE_DOCS_REPLACE_TOOL_NAME,
  GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
} from '#shared/utils/google-docs-edit'
import { buildGoogleDocsTools } from '~~/server/utils/google/docs-tools'
import { readGoogleToolFailure } from '~~/server/utils/google/tool-call-log'
import { resolveToolApproval } from '~~/server/utils/tool-approval/policy'
import { createApprovalState } from '~~/server/utils/tool-approval/state'

const mocks = vi.hoisted(() => ({
  edit: vi.fn(),
  replace: vi.fn(),
}))

vi.mock('~~/server/utils/google/docs-edit', () => ({
  editGoogleDoc: mocks.edit,
  replaceGoogleDocContent: mocks.replace,
}))

const TARGET = { fileId: 'f_1', driveFileId: 'drive-1', name: 'Plan' }

vi.mock('~~/server/utils/google/edit-target', () => ({
  readPickedEditTarget: async () => TARGET,
}))

const INPUT = {
  fileId: 'f_1',
  changes: [{ type: 'replace', find: 'old text', replaceWith: 'new text' }],
}
const logger = { set: vi.fn() }

async function build() {
  const built = await buildGoogleDocsTools({
    db: {} as never,
    kv: {} as never,
    userId: 7,
    guard: {
      consumeCall: vi.fn(),
      serialized: async (run: () => Promise<unknown>) => await run(),
    } as never,
    clients: {
      clientOf: () => 'byo',
      tokenOf: (toolName: string) => ({ clientMode: 'byo', toolName }),
    } as never,
    logger: logger as never,
  })

  return {
    ...built,
    run: async (toolName: string) => {
      return await built.tools[toolName]!.execute!(
        INPUT as never,
        { toolCallId: 'call-1', messages: [] } as never,
      )
    },
  }
}

beforeEach(() => {
  mocks.edit.mockReset()
  mocks.edit.mockResolvedValue({
    status: 'ok',
    target: TARGET,
    suggestions: 1,
    replanned: false,
  })
  logger.set.mockClear()
})

describe('buildGoogleDocsTools', () => {
  it('sends each suggest tool with its own access rule', async () => {
    const { run } = await build()

    await run(GOOGLE_DOCS_EDIT_TOOL_NAME)
    await run(GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME)

    expect(mocks.edit.mock.calls.map(([input]) => input.access))
      .toEqual(['own', 'shared'])
    expect(mocks.edit.mock.calls.map(([input]) => input.token.toolName))
      .toEqual([
        GOOGLE_DOCS_EDIT_TOOL_NAME,
        GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
      ])
  })

  it('says on the card that the Doc is shared', async () => {
    const { entries } = await build()

    expect(await entries.get(GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME)!
      .describe?.(INPUT)).toMatch(/^Suggest 1 change in .Plan., a shared/)
    expect(await entries.get(GOOGLE_DOCS_EDIT_TOOL_NAME)!.describe?.(INPUT))
      .toMatch(/^Suggest 1 change in .Plan. in Google Docs$/)
  })

  it('asks for a shared Doc even when Always allow is stored', async () => {
    const { entries } = await build()

    for (const toolName of [
      GOOGLE_DOCS_EDIT_TOOL_NAME,
      GOOGLE_DOCS_REPLACE_TOOL_NAME,
      GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
    ]) {
      const decision = resolveToolApproval({
        descriptor: entries.get(toolName)!.descriptor,
        state: createApprovalState(),
        permissionMode: 'allow',
      })

      expect(decision.status.type, toolName).toBe(
        toolName === GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME
          ? 'user-approval'
          : 'not-applicable',
      )
    }
  })

  it('refuses hidden text in the input schema, before any card', async () => {
    const { tools } = await build()

    for (const toolName of [
      GOOGLE_DOCS_EDIT_TOOL_NAME,
      GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
    ]) {
      const schema = tools[toolName]!.inputSchema as unknown as z.ZodType
      const hidden = `Looks good${'\uFE01\uFE02'.repeat(8)}`

      expect(schema.safeParse(INPUT).success).toBe(true)
      expect(schema.safeParse({
        fileId: 'f_1',
        changes: [{ type: 'insert_after', anchor: 'Intro', text: hidden }],
      }).success, toolName).toBe(false)
    }
  })

  it('returns no document text and logs none', async () => {
    const { run } = await build()
    const output = await run(GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME)

    expect(output).toMatchObject({ edited: true, suggestions: 1 })
    expect(JSON.stringify([output, logger.set.mock.calls]))
      .not.toMatch(/old text|new text/)
  })

  it('reports a write without saved suggestions as not confirmed',
    async () => {
      mocks.edit.mockResolvedValue({
        status: 'failed',
        code: 'failed',
        message: 'x',
        step: 'write',
      })

      const { run } = await build()
      const failure = await run(GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME)
        .catch((exception: unknown) => exception)

      expect(readGoogleToolFailure(failure)).toMatchObject({
        outcome: 'http_error',
      })
      expect((failure as Error).message).toContain('may or may not')
    })
})
