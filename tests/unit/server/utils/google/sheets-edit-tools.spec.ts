import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ZodType } from 'zod'
import { GOOGLE_SHEETS_EDIT_TOOL_NAME } from '#shared/utils/google-sheets-edit'
import { buildGoogleSheetsEditTools } from '~~/server/utils/google/sheets-edit-tools'
import { readGoogleToolFailure } from '~~/server/utils/google/tool-call-log'

const mocks = vi.hoisted(() => ({
  result: {} as Record<string, unknown>,
  edit: vi.fn(),
  client: 'besidka' as 'besidka' | 'byo',
}))

vi.mock('~~/server/utils/google/sheets-edit', () => ({
  editGoogleSheet: mocks.edit,
}))

vi.mock('~~/server/utils/google/edit-target', () => ({
  readPickedEditTarget: async (
    _db: unknown,
    _userId: number,
    _spaceId: number | null,
    id: string,
  ) => {
    return id === 'f_1'
      ? { fileId: 'f_1', driveFileId: 'drive-1', name: 'Hours' }
      : null
  },
}))

const TARGET = { fileId: 'f_1', driveFileId: 'drive-1', name: 'Hours' }
const CHANGE = {
  type: 'set_cell',
  tab: 'Hours',
  cell: 'D4',
  before: '4.5',
  after: '5',
}
const logger = { set: vi.fn() }
const guard = {
  consumeCall: vi.fn(),
  serialized: async (run: () => Promise<unknown>) => await run(),
}

async function build() {
  const built = await buildGoogleSheetsEditTools({
    db: {} as never,
    kv: {} as never,
    userId: 7,
    organizationId: null,
    guard: guard as never,
    clients: {
      clientOf: () => mocks.client,
      tokenOf: () => ({ clientMode: mocks.client, requiredScopes: [] }),
    } as never,
    logger: logger as never,
  })

  return {
    schema: built.tools[GOOGLE_SHEETS_EDIT_TOOL_NAME]!.inputSchema as ZodType,
    entry: built.entries.get(GOOGLE_SHEETS_EDIT_TOOL_NAME)!,
    run: async (input: unknown) => {
      return await built.tools[GOOGLE_SHEETS_EDIT_TOOL_NAME]!.execute!(
        input as never,
        { toolCallId: 'call-1', messages: [] } as never,
      )
    },
  }
}

beforeEach(() => {
  mocks.client = 'besidka'
  mocks.edit.mockReset()
  mocks.edit.mockImplementation(async () => mocks.result)
  guard.consumeCall.mockClear()
  logger.set.mockClear()
})

describe('buildGoogleSheetsEditTools', () => {
  it('registers a write entry for the client that runs it', async () => {
    mocks.client = 'byo'

    const { entry } = await build()

    expect(entry.descriptor).toMatchObject({
      family: 'google',
      access: 'write',
      toolName: GOOGLE_SHEETS_EDIT_TOOL_NAME,
      googleClient: 'byo',
    })
    expect(entry.taint).toBeNull()
  })

  it('names the file and counts the changes on the card', async () => {
    const { entry } = await build()
    const formats = { type: 'set_format', tab: 'A', range: 'D:D', format: '0' }

    expect(await entry.describe?.({
      fileId: 'f_1',
      changes: [CHANGE, CHANGE, formats],
    })).toMatch(/^Change 2 cells and 1 number format in .Hours. in Google/)
    expect(await entry.describe?.({ fileId: 'f_2', changes: [CHANGE] }))
      .toBeNull()
  })

  it('answers with counts and a link, never with cell content', async () => {
    mocks.result = { status: 'ok', target: TARGET, cells: 1, formats: 0 }

    const { run } = await build()
    const output = await run({ fileId: 'f_1', changes: [CHANGE] })

    expect(output).toMatchObject({ edited: true, cells: 1, formats: 0 })
    expect(JSON.stringify(output)).not.toContain('4.5')
    expect(JSON.stringify(logger.set.mock.calls)).not.toContain('4.5')
    expect(guard.consumeCall).toHaveBeenCalledTimes(1)
  })

  it('refuses a formula that loads data before any request', async () => {
    const { run } = await build()
    const failure = await run({
      fileId: 'f_1',
      changes: [{ ...CHANGE, after: '=IMPORTDATA("https://example.com")' }],
    }).catch((exception: unknown) => exception)

    expect(readGoogleToolFailure(failure)).toMatchObject({
      outcome: 'invalid_input',
    })
    expect(mocks.edit).not.toHaveBeenCalled()
  })

  it('returns a request it would refuse to the model before any card',
    async () => {
      const { schema } = await build()
      const refused = schema.safeParse({
        fileId: 'f_1',
        changes: [{ ...CHANGE, after: CHANGE.before }],
      })

      expect(schema.safeParse({ fileId: 'f_1', changes: [CHANGE] }).success)
        .toBe(true)
      expect(refused.error?.issues).toMatchObject([{
        path: ['changes'],
        message: expect.stringContaining('Change 1: The new value is the same'),
      }])
    })

  it.each([
    ['a refusal', { step: 'plan', code: 'value_changed', changeIndex: 0 },
      { outcome: 'refused', code: 'value_changed', changeIndex: 0 }],
    ['a refused write', { step: 'write', code: 'failed', httpStatus: 400 },
      { outcome: 'refused', httpStatus: 400 }],
    ['an unconfirmed write', { step: 'write', code: 'failed', httpStatus: 500 },
      { outcome: 'http_error', httpStatus: 500 }],
    ['an expired connection', { step: 'token', code: 'reauthorize' },
      { outcome: 'needs_reauth' }],
  ])('records %s', async (_name, failed, record) => {
    mocks.result = { status: 'failed', message: 'Stopped.', ...failed }

    const { run } = await build()
    const failure = await run({ fileId: 'f_1', changes: [CHANGE] })
      .catch((exception: unknown) => exception)

    expect(readGoogleToolFailure(failure)).toMatchObject(record)
    expect((failure as Error).message).toBe(
      record.outcome === 'http_error'
        ? 'Google did not confirm the change, so it may or may not have been '
        + 'made. Check before trying again.'
        : 'Stopped.',
    )
  })
})
