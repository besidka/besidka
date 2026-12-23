import { beforeEach, describe, expect, it, vi } from 'vitest'
import { validateSheetsEditChanges } from '#shared/utils/google-sheets-edit'
import { editGoogleSheet } from '~~/server/utils/google/sheets-edit'

const mocks = vi.hoisted(() => ({
  token: { status: 'ok', accessToken: 'token-1' } as Record<string, unknown>,
}))

vi.mock('~~/server/utils/google/tokens', () => ({
  GOOGLE_DRIVE_PICKED_TOKEN: {
    clientMode: 'besidka',
    requiredScopes: ['https://www.googleapis.com/auth/drive.file'],
  },
  getGoogleAccessToken: vi.fn(async () => mocks.token),
}))

const FILE_ID = 'f_1'
const DRIVE_ID = '1SheetSheetSheetSheetSheetSheet01'
const SPREADSHEET_URL
  = `https://sheets.googleapis.com/v4/spreadsheets/${DRIVE_ID}`

vi.mock('~~/server/utils/google/drive-save', () => ({
  isDecodableBesidkaId: (value: string) => value === FILE_ID,
}))

const OWN_SHEET = {
  id: DRIVE_ID,
  mimeType: 'application/vnd.google-apps.spreadsheet',
  ownedByMe: true,
  shared: false,
  trashed: false,
  capabilities: { canEdit: true },
}

const TABS = {
  sheets: [
    {
      properties: {
        title: 'Summary',
        sheetType: 'GRID',
        gridProperties: { rowCount: 20, columnCount: 5 },
      },
    },
    {
      properties: {
        sheetId: 77,
        title: 'Hours',
        sheetType: 'GRID',
        gridProperties: { rowCount: 100, columnCount: 8 },
      },
    },
    { properties: { sheetId: 9, title: 'Chart', sheetType: 'OBJECT' } },
  ],
}

function cellsAnswer(cells: Array<{
  sheetId?: number
  row: number
  column: number
  cell?: Record<string, unknown>
}>) {
  return {
    sheets: cells.map(({ sheetId, row, column, cell }) => ({
      properties: { ...(sheetId === undefined ? {} : { sheetId }) },
      data: [{
        startRow: row,
        startColumn: column,
        ...(cell ? { rowData: [{ values: [cell] }] } : {}),
      }],
    })),
  }
}

const LIVE_NUMBER = {
  userEnteredValue: { numberValue: 4.5 },
  formattedValue: '4.50',
  effectiveFormat: { numberFormat: { type: 'NUMBER', pattern: '0.00' } },
}

interface Answer {
  status: number
  body: unknown
}

function json({ status, body }: Answer): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function createGoogle(options: {
  metadata?: Record<string, unknown>
  tabs?: Answer
  cells?: Answer
  write?: Answer | Error
}) {
  const calls: Array<{ url: URL, body: Record<string, unknown> | null }> = []
  const fetchImpl = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input)
    const body = init.body instanceof Uint8Array
      ? JSON.parse(new TextDecoder().decode(init.body))
      : null

    calls.push({ url, body })

    if (url.hostname === 'www.googleapis.com') {
      return json({ status: 200, body: options.metadata ?? OWN_SHEET })
    }

    if (url.pathname.endsWith(':getByDataFilter')) {
      return json(options.cells ?? {
        status: 200,
        body: cellsAnswer([
          { sheetId: 77, row: 3, column: 3, cell: LIVE_NUMBER },
        ]),
      })
    }

    if (url.pathname.endsWith(':batchUpdate')) {
      if (options.write instanceof Error) {
        throw options.write
      }

      return json(options.write ?? { status: 200, body: {} })
    }

    return json(options.tabs ?? { status: 200, body: TABS })
  })

  return {
    calls,
    fetchImpl,
    writeCall: () => {
      return calls.find(call => call.url.pathname.endsWith(':batchUpdate'))
    },
  }
}

const outdated = vi.fn()

function fakeDb() {
  const chain = {
    update: () => ({
      set: (values: unknown) => ({
        where: async () => outdated(values),
      }),
    }),
    select: () => chain,
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: async () => [{ id: FILE_ID, name: 'Hours', externalId: DRIVE_ID }],
  }

  return chain as unknown as ReturnType<typeof useDb>
}

const SET_CELL = {
  type: 'set_cell',
  tab: 'Hours',
  cell: 'D4',
  before: '4.5',
  after: '5',
}

const logger = { set: vi.fn() }

async function edit(
  google: ReturnType<typeof createGoogle>,
  changes: unknown[] = [SET_CELL],
  extra: Record<string, unknown> = {},
) {
  const validated = validateSheetsEditChanges(changes)

  if (!validated.ok) {
    throw new TypeError(validated.message)
  }

  return await editGoogleSheet({
    db: fakeDb(),
    kv: {} as never,
    userId: 7,
    fileId: FILE_ID,
    logger,
    fetchImpl: google.fetchImpl as never,
    changes: validated.value,
    ...extra,
  })
}

beforeEach(() => {
  mocks.token = { status: 'ok', accessToken: 'token-1' }
  logger.set.mockClear()
  outdated.mockReset()
})

describe('editGoogleSheet', () => {
  it('names a value it cannot read as a number and writes nothing',
    async () => {
      const google = createGoogle({})
      const result = await edit(google, [{ ...SET_CELL, after: '5,50' }])

      expect(result).toMatchObject({
        status: 'failed',
        code: 'unclear_value',
        changeIndex: 0,
      })
      expect(google.writeCall()).toBeUndefined()
    })

  it.each([
    ['D2:D', 0.5],
    ['D4', 0.5],
    ['D5:D', undefined],
    ['E:E', undefined],
  ])('reads 50%% by the format the same call sets for %s', async (
    range,
    numberValue,
  ) => {
    const google = createGoogle({})
    const result = await edit(google, [
      { ...SET_CELL, after: '50%' },
      { type: 'set_format', tab: 'Hours', range, format: '0%' },
    ])
    const requests = google.writeCall()?.body?.requests

    if (numberValue === undefined) {
      expect(result).toMatchObject({ code: 'unclear_value' })
      expect(requests).toBeUndefined()

      return
    }

    expect(result.status).toBe('ok')
    expect(JSON.stringify(requests)).toContain(`"numberValue":${numberValue}`)
  })

  it('writes the cells and formats in one batch after reading them',
    async () => {
      const google = createGoogle({})
      const result = await edit(google, [
        SET_CELL,
        { type: 'set_format', tab: 'Hours', range: 'D2:D', format: '0.0' },
        { type: 'set_format', tab: 'Summary', range: 'A1', format: 'General' },
      ])

      expect(result).toMatchObject({ status: 'ok', cells: 1, formats: 2 })
      expect(google.calls.map(call => call.url.origin + call.url.pathname))
        .toEqual([
          `https://www.googleapis.com/drive/v3/files/${DRIVE_ID}`,
          SPREADSHEET_URL,
          `${SPREADSHEET_URL}:getByDataFilter`,
          `${SPREADSHEET_URL}:batchUpdate`,
        ])
      expect(google.calls[2]?.body).toEqual({
        dataFilters: [{
          gridRange: {
            sheetId: 77,
            startRowIndex: 3,
            endRowIndex: 4,
            startColumnIndex: 3,
            endColumnIndex: 4,
          },
        }],
      })
      expect(google.writeCall()?.body).toEqual({
        requests: [
          {
            updateCells: {
              start: { sheetId: 77, rowIndex: 3, columnIndex: 3 },
              rows: [{ values: [{ userEnteredValue: { numberValue: 5 } }] }],
              fields: 'userEnteredValue',
            },
          },
          {
            repeatCell: {
              range: {
                sheetId: 77,
                startRowIndex: 1,
                endRowIndex: 100,
                startColumnIndex: 3,
                endColumnIndex: 4,
              },
              cell: {
                userEnteredFormat: {
                  numberFormat: { type: 'NUMBER', pattern: '0.0' },
                },
              },
              fields: 'userEnteredFormat.numberFormat',
            },
          },
          {
            repeatCell: {
              range: {
                sheetId: 0,
                startRowIndex: 0,
                endRowIndex: 1,
                startColumnIndex: 0,
                endColumnIndex: 1,
              },
              cell: {},
              fields: 'userEnteredFormat.numberFormat',
            },
          },
        ],
      })
    })

  it('does not read cells for a call that only sets formats', async () => {
    const google = createGoogle({})

    await edit(google, [
      { type: 'set_format', tab: 'Hours', range: 'D:D', format: '0.00' },
    ])

    expect(google.calls).toHaveLength(3)
  })

  it.each([
    ['shared', { shared: true }, 'not_own_unshared'],
    ['of unknown sharing', { shared: undefined }, 'not_own_unshared'],
    ['not owned', { ownedByMe: false }, 'not_own_unshared'],
    ['on a shared drive', { driveId: '0Drive' }, 'not_own_unshared'],
    ['read-only', { capabilities: { canEdit: false } }, 'no_edit_access'],
    ['an xlsx file', { mimeType: 'application/x-xlsx' }, 'not_google_sheet'],
    ['in the trash', { trashed: true }, 'not_found'],
  ])('refuses a sheet that is %s before opening it',
    async (_name, metadata, code) => {
      const google = createGoogle({ metadata: { ...OWN_SHEET, ...metadata } })

      expect(await edit(google))
        .toMatchObject({ status: 'failed', step: 'drive_check', code })
      expect(google.calls).toHaveLength(1)
    })

  it('changes nothing when a cell no longer holds the quoted value',
    async () => {
      const google = createGoogle({
        cells: {
          status: 200,
          body: cellsAnswer([
            { sheetId: 77, row: 3, column: 3, cell: LIVE_NUMBER },
            { sheetId: 77, row: 4, column: 3, cell: LIVE_NUMBER },
          ]),
        },
      })
      const result = await edit(google, [
        SET_CELL,
        { ...SET_CELL, cell: 'D5', before: '7' },
      ])

      expect(result).toMatchObject({
        status: 'failed',
        step: 'plan',
        code: 'value_changed',
        changeIndex: 1,
      })
      expect((result as { message: string }).message).toMatch(/^Change 2: /)
      expect(google.writeCall()).toBeUndefined()
    })

  it('takes a cell the answer names without data as empty', async () => {
    const google = createGoogle({
      cells: {
        status: 200,
        body: cellsAnswer([{ sheetId: 77, row: 3, column: 3 }]),
      },
    })

    expect(await edit(google, [{ ...SET_CELL, before: '' }]))
      .toMatchObject({ status: 'ok' })
  })

  it('never takes a cell the answer left out as empty', async () => {
    const google = createGoogle({ cells: { status: 200, body: {} } })

    expect(await edit(google, [{ ...SET_CELL, before: '' }]))
      .toMatchObject({ status: 'failed', code: 'unreadable' })
    expect(google.writeCall()).toBeUndefined()
  })

  it.each([
    ['an unknown tab', { ...SET_CELL, tab: 'hours' }, 'tab_not_found'],
    ['a chart tab', { ...SET_CELL, tab: 'Chart' }, 'tab_not_found'],
    ['a cell outside the tab', { ...SET_CELL, cell: 'Z4' }, 'outside_sheet'],
    ['a range outside the tab',
      { type: 'set_format', tab: 'Hours', range: 'D2:D101', format: '0' },
      'outside_sheet'],
  ])('refuses %s', async (_name, change, code) => {
    const google = createGoogle({})

    expect(await edit(google, [change]))
      .toMatchObject({ status: 'failed', step: 'plan', code, changeIndex: 0 })
    expect(google.calls).toHaveLength(2)
  })

  it('tells an API that is off in the own project from Besidka\'s project',
    async () => {
      const tabs = {
        status: 403,
        body: {
          error: {
            status: 'PERMISSION_DENIED',
            details: [{ reason: 'SERVICE_DISABLED' }],
          },
        },
      }

      expect(await edit(createGoogle({ tabs })))
        .toMatchObject({ code: 'api_disabled', step: 'sheets_read' })
      expect(await edit(createGoogle({ tabs }), [SET_CELL], {
        token: { clientMode: 'byo', requiredScopes: [] },
      })).toMatchObject({ code: 'api_disabled_own', step: 'sheets_read' })
    })

  it('reports a refused write and lets an unknown outcome throw', async () => {
    const refused = createGoogle({
      write: { status: 403, body: { error: { status: 'PERMISSION_DENIED' } } },
    })

    expect(await edit(refused))
      .toMatchObject({ code: 'google_refused', step: 'write' })
    await expect(edit(createGoogle({ write: new Error('network') })))
      .rejects.toThrow()
  })

  it('makes the stored copies outdated once the write was sent, whatever '
    + 'its answer', async () => {
    const onWrite = vi.fn()

    await edit(createGoogle({}), [SET_CELL], { onWrite })
    await edit(createGoogle({ write: new Error('network') }), [SET_CELL], {
      onWrite,
    }).catch(() => undefined)

    expect(outdated.mock.calls)
      .toEqual([[{ externalModifiedAt: null }], [{ externalModifiedAt: null }]])
    expect(onWrite.mock.calls).toEqual([[DRIVE_ID], [DRIVE_ID]])

    await edit(createGoogle({}), [{ ...SET_CELL, before: '9' }], { onWrite })

    expect(outdated).toHaveBeenCalledTimes(2)
  })

  it('keeps the answer of a write when the copies cannot be marked',
    async () => {
      outdated.mockRejectedValue(new Error('D1'))

      expect(await edit(createGoogle({}))).toMatchObject({ status: 'ok' })
    })

  it('reads a new number by the locale of the spreadsheet', async () => {
    const cells = {
      status: 200,
      body: cellsAnswer([{ sheetId: 77, row: 3, column: 3 }]),
    }
    const change = { ...SET_CELL, before: '', after: '1.300' }
    const answer = async (locale: string) => await edit(createGoogle({
      cells,
      tabs: { status: 200, body: { ...TABS, properties: { locale } } },
    }), [change])

    expect(await answer('de_DE'))
      .toMatchObject({ code: 'unclear_value', changeIndex: 0 })
    expect(await answer('en_US')).toMatchObject({ status: 'ok' })
  })

  it('does not call Google without a token', async () => {
    mocks.token = { status: 'not_connected' }

    const google = createGoogle({})

    expect(await edit(google))
      .toMatchObject({ code: 'not_connected', step: 'token' })
    expect(google.calls).toHaveLength(0)
  })
})
