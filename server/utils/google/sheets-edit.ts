import { GOOGLE_SHEETS_AUTOMATIC_FORMAT } from '#shared/utils/google-sheets-edit'
import type {
  GoogleSheetsChange,
  GoogleSheetsSetCellChange,
  GoogleSheetsSetFormatChange,
} from '#shared/utils/google-sheets-edit'
import {
  beforeEditWrite,
  checkEditTarget,
  classifyEditFailure,
  googleEditFetchOptions,
  readEditAccessToken,
  readPickedEditTarget,
  runEditWrite,
} from '~~/server/utils/google/edit-target'
import type {
  GoogleAnswerFailure,
  GoogleEditCallInput,
  GoogleEditTarget,
} from '~~/server/utils/google/edit-target'
import {
  GOOGLE_RESPONSE_TOO_LARGE_MESSAGE,
  googleFetchJson,
} from '~~/server/utils/google/http'
import {
  asArray,
  asIndex,
  asRecord,
  asString,
} from '~~/server/utils/google/sheets-conditions'
import { GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES } from '~~/server/utils/google/sheets-edit-messages'
import type { GoogleSheetsEditFailureCode } from '~~/server/utils/google/sheets-edit-messages'
import {
  cellValueToWrite,
  groupsWithDots,
  matchesLiveCell,
  numberFormatToWrite,
  readLiveCell,
} from '~~/server/utils/google/sheets-edit-values'
import type { SheetNumberFormat } from '~~/server/utils/google/sheets-edit-values'

const SPREADSHEETS_URL = 'https://sheets.googleapis.com/v4/spreadsheets'
const GOOGLE_SHEET_MIME_TYPE = 'application/vnd.google-apps.spreadsheet'
const TABS_FIELDS = 'properties(locale),sheets(properties(sheetId,title,'
  + 'sheetType,gridProperties(rowCount,columnCount)))'
const CELLS_FIELDS = 'sheets(properties(sheetId),data(startRow,startColumn,'
  + 'rowData(values(userEnteredValue,effectiveValue,formattedValue,'
  + 'effectiveFormat(numberFormat)))))'

export const GOOGLE_SHEETS_EDIT_READ_MAX_BYTES = 2 * 1024 * 1024

/**
 * Where a Sheets edit stopped: `write` is the batch that changes the
 * spreadsheet, every other step comes before any change.
 */
export type GoogleSheetsEditStep
  = | 'target'
    | 'token'
    | 'drive_check'
    | 'sheets_read'
    | 'plan'
    | 'write'

export interface GoogleSheetsFailure {
  status: 'failed'
  code: GoogleSheetsEditFailureCode
  message: string
  step: GoogleSheetsEditStep
  changeIndex?: number
  httpStatus?: number
  reason?: string
}

export type GoogleSheetsEditResult
  = | { status: 'ok', target: GoogleEditTarget, cells: number, formats: number }
    | GoogleSheetsFailure

interface SheetsAnswerFailure extends Omit<GoogleAnswerFailure, 'code'> {
  code: GoogleSheetsEditFailureCode | 'wrong_type'
  changeIndex?: number
}

interface SheetTab {
  sheetId: number
  title: string
  rowCount: number
  columnCount: number
}

interface PlacedChange<Change extends GoogleSheetsChange> {
  index: number
  tab: SheetTab
  change: Change
}

type JsonRecord = Record<string, unknown>

function failed(
  step: GoogleSheetsEditStep,
  failure: SheetsAnswerFailure | SheetsAnswerFailure['code'],
): GoogleSheetsFailure {
  const answer: SheetsAnswerFailure
    = typeof failure === 'string' ? { code: failure } : failure
  const code = answer.code === 'wrong_type' ? 'not_google_sheet' : answer.code
  const prefix = answer.changeIndex === undefined
    ? ''
    : `Change ${answer.changeIndex + 1}: `

  return {
    status: 'failed',
    code,
    message: `${prefix}${GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES[code]}`,
    step,
    ...(answer.changeIndex === undefined
      ? {}
      : { changeIndex: answer.changeIndex }),
    ...(answer.httpStatus === undefined
      ? {}
      : { httpStatus: answer.httpStatus }),
    ...(answer.reason ? { reason: answer.reason } : {}),
  }
}

async function readSheetsJson(
  input: GoogleEditCallInput,
  url: string,
  accessToken: string,
  body?: JsonRecord,
): Promise<
  | { ok: true, body: JsonRecord }
  | { ok: false, failure: SheetsAnswerFailure }
> {
  let response: Awaited<ReturnType<typeof googleFetchJson>>

  try {
    response = await googleFetchJson(
      url,
      {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${accessToken}` },
        ...(body ? { rawBody: jsonBody(body) } : {}),
      },
      googleEditFetchOptions(input, GOOGLE_SHEETS_EDIT_READ_MAX_BYTES),
    )
  } catch (exception) {
    const message = exception instanceof Error ? exception.message : ''

    if (message === GOOGLE_RESPONSE_TOO_LARGE_MESSAGE) {
      return { ok: false, failure: { code: 'too_large' } }
    }

    throw exception
  }

  if (!response.ok || !response.body) {
    return {
      ok: false,
      failure: classifyEditFailure(
        response.status,
        response.body,
        input.token,
      ),
    }
  }

  return { ok: true, body: response.body }
}

function jsonBody(body: JsonRecord) {
  return {
    contentType: 'application/json',
    data: new TextEncoder().encode(JSON.stringify(body)),
  }
}

function parseTabs(body: JsonRecord): SheetTab[] {
  return asArray(body.sheets).flatMap((sheet) => {
    const properties = asRecord(asRecord(sheet)?.properties)
    const grid = asRecord(properties?.gridProperties)
    const title = asString(properties?.title)
    const type = asString(properties?.sheetType) ?? 'GRID'

    return title !== undefined && type === 'GRID'
      ? [{
        sheetId: asIndex(properties?.sheetId) ?? 0,
        title,
        rowCount: asIndex(grid?.rowCount) ?? 0,
        columnCount: asIndex(grid?.columnCount) ?? 0,
      }]
      : []
  })
}

function isInsideTab(change: GoogleSheetsChange, tab: SheetTab): boolean {
  if (change.type === 'set_cell') {
    return change.row < tab.rowCount && change.column < tab.columnCount
  }

  const { startRow, endRow, endColumn } = change.area

  return startRow < tab.rowCount
    && (endRow ?? tab.rowCount) <= tab.rowCount
    && endColumn <= tab.columnCount
}

type Placement
  = | {
    ok: true
    cells: Array<PlacedChange<GoogleSheetsSetCellChange>>
    formats: Array<PlacedChange<GoogleSheetsSetFormatChange>>
  }
  | { ok: false, failure: SheetsAnswerFailure }

function placeChanges(
  changes: readonly GoogleSheetsChange[],
  tabs: readonly SheetTab[],
): Placement {
  const cells: Array<PlacedChange<GoogleSheetsSetCellChange>> = []
  const formats: Array<PlacedChange<GoogleSheetsSetFormatChange>> = []

  for (const [index, change] of changes.entries()) {
    const tab = tabs.find(candidate => candidate.title === change.tab)

    if (!tab) {
      return {
        ok: false,
        failure: { code: 'tab_not_found', changeIndex: index },
      }
    }

    if (!isInsideTab(change, tab)) {
      return {
        ok: false,
        failure: { code: 'outside_sheet', changeIndex: index },
      }
    }

    if (change.type === 'set_cell') {
      cells.push({ index, tab, change })
    } else {
      formats.push({ index, tab, change })
    }
  }

  return { ok: true, cells, formats }
}

function cellKey(sheetId: number, row: number, column: number): string {
  return `${sheetId}:${row}:${column}`
}

function parseCells(body: JsonRecord): Map<string, JsonRecord> {
  const cells = new Map<string, JsonRecord>()

  for (const item of asArray(body.sheets)) {
    const sheet = asRecord(item)
    const sheetId = asIndex(asRecord(sheet?.properties)?.sheetId) ?? 0

    for (const block of asArray(sheet?.data)) {
      const grid = asRecord(block)
      const row = asIndex(grid?.startRow) ?? 0
      const column = asIndex(grid?.startColumn) ?? 0
      const [firstRow] = asArray(grid?.rowData)
      const [firstCell] = asArray(asRecord(firstRow)?.values)

      cells.set(cellKey(sheetId, row, column), asRecord(firstCell) ?? {})
    }
  }

  return cells
}

/**
 * The number format the same call gives a cell, the last one when several
 * ranges cover it, or null when the call leaves its format alone.
 */
function newFormatOf(
  formats: ReadonlyArray<PlacedChange<GoogleSheetsSetFormatChange>>,
  tab: SheetTab,
  cell: GoogleSheetsSetCellChange,
): SheetNumberFormat | null {
  const covering = formats.findLast((format) => {
    const { startRow, endRow, startColumn, endColumn } = format.change.area

    return format.tab.sheetId === tab.sheetId
      && cell.row >= startRow
      && cell.row < (endRow ?? tab.rowCount)
      && cell.column >= startColumn
      && cell.column < endColumn
  })

  if (!covering) {
    return null
  }

  if (covering.change.format === GOOGLE_SHEETS_AUTOMATIC_FORMAT) {
    return { formatType: '', pattern: '' }
  }

  const { type, pattern } = numberFormatToWrite(covering.change.format)

  return { formatType: type, pattern }
}

/**
 * The batch of a Sheets edit, or the first change that no longer fits the
 * live cells. A cell the answer left out is unknown, never empty, so it is
 * refused as unreadable.
 */
function planRequests(
  placement: Extract<Placement, { ok: true }>,
  liveCells: ReadonlyMap<string, JsonRecord>,
  hasDotGroups: boolean,
):
  | { ok: true, requests: JsonRecord[] }
  | { ok: false, failure: SheetsAnswerFailure } {
  const requests: JsonRecord[] = []

  for (const { index, tab, change } of placement.cells) {
    const body = liveCells.get(
      cellKey(tab.sheetId, change.row, change.column),
    )

    if (!body) {
      return { ok: false, failure: { code: 'unreadable' } }
    }

    const live = readLiveCell(body)
    const match = matchesLiveCell(change.before, live)

    if (match !== 'ok') {
      return { ok: false, failure: { code: match, changeIndex: index } }
    }

    const values = cellValueToWrite(
      change,
      live,
      newFormatOf(placement.formats, tab, change),
      hasDotGroups,
    )

    if (!values) {
      return {
        ok: false,
        failure: { code: 'unclear_value', changeIndex: index },
      }
    }

    requests.push({
      updateCells: {
        start: {
          sheetId: tab.sheetId,
          rowIndex: change.row,
          columnIndex: change.column,
        },
        rows: [{ values: [values] }],
        fields: 'userEnteredValue',
      },
    })
  }

  for (const { tab, change } of placement.formats) {
    const { startRow, endRow, startColumn, endColumn } = change.area
    const isAutomatic = change.format === GOOGLE_SHEETS_AUTOMATIC_FORMAT

    requests.push({
      repeatCell: {
        range: {
          sheetId: tab.sheetId,
          startRowIndex: startRow,
          endRowIndex: endRow ?? tab.rowCount,
          startColumnIndex: startColumn,
          endColumnIndex: endColumn,
        },
        cell: isAutomatic
          ? {}
          : {
            userEnteredFormat: {
              numberFormat: numberFormatToWrite(change.format),
            },
          },
        fields: 'userEnteredFormat.numberFormat',
      },
    })
  }

  return { ok: true, requests }
}

async function readLiveCells(
  input: GoogleEditCallInput,
  spreadsheetUrl: string,
  accessToken: string,
  cells: ReadonlyArray<PlacedChange<GoogleSheetsSetCellChange>>,
): ReturnType<typeof readSheetsJson> {
  return await readSheetsJson(
    input,
    `${spreadsheetUrl}:getByDataFilter`
    + `?fields=${encodeURIComponent(CELLS_FIELDS)}`,
    accessToken,
    {
      dataFilters: cells.map(({ tab, change }) => {
        return {
          gridRange: {
            sheetId: tab.sheetId,
            startRowIndex: change.row,
            endRowIndex: change.row + 1,
            startColumnIndex: change.column,
            endColumnIndex: change.column + 1,
          },
        }
      }),
    },
  )
}

/**
 * Changes cells and number formats of a picked Google Sheet in place. The
 * live Drive check runs first (own, unshared, not on a shared drive). Then
 * the tabs are read, and the live value of every cell to change, which must
 * match the value the model sent as `before`: that is the value the user saw
 * on the card, and a cell someone changed since is left alone. A formula is
 * replaced only when `before` quotes it. One `batchUpdate` sends everything,
 * and Google applies all of it or nothing. The Sheets API has no revision
 * guard, so a change made between the read and the write (well under a
 * second apart) is not detected; the version history keeps both.
 */
export async function editGoogleSheet(
  input: GoogleEditCallInput & { changes: readonly GoogleSheetsChange[] },
): Promise<GoogleSheetsEditResult> {
  const target = await readPickedEditTarget(
    input.db,
    input.userId,
    input.organizationId,
    input.fileId,
  )

  if (!target) {
    return failed('target', 'not_found')
  }

  const token = await readEditAccessToken(input)

  if (!token.ok) {
    return failed('token', token.code)
  }

  const { accessToken } = token
  const refusal = await beforeEditWrite(input, () => {
    return checkEditTarget(input, target, accessToken, GOOGLE_SHEET_MIME_TYPE)
  })

  if (refusal) {
    return failed('drive_check', refusal)
  }

  const spreadsheetUrl = `${SPREADSHEETS_URL}/${target.driveFileId}`
  const tabs = await beforeEditWrite(input, () => {
    return readSheetsJson(
      input,
      `${spreadsheetUrl}?fields=${encodeURIComponent(TABS_FIELDS)}`,
      accessToken,
    )
  })

  if ('code' in tabs) {
    return failed('sheets_read', tabs)
  }

  if (!tabs.ok) {
    return failed('sheets_read', tabs.failure)
  }

  const placement = placeChanges(input.changes, parseTabs(tabs.body))

  if (!placement.ok) {
    return failed('plan', placement.failure)
  }

  let liveCells = new Map<string, JsonRecord>()

  if (placement.cells.length > 0) {
    const cells = await beforeEditWrite(input, () => {
      return readLiveCells(
        input,
        spreadsheetUrl,
        accessToken,
        placement.cells,
      )
    })

    if ('code' in cells) {
      return failed('sheets_read', cells)
    }

    if (!cells.ok) {
      return failed('sheets_read', cells.failure)
    }

    liveCells = parseCells(cells.body)
  }

  const locale = asString(asRecord(tabs.body.properties)?.locale)
  const plan = planRequests(placement, liveCells, groupsWithDots(locale))

  if (!plan.ok) {
    return failed('plan', plan.failure)
  }

  const response = await runEditWrite(input, target, () => {
    return googleFetchJson(
      `${spreadsheetUrl}:batchUpdate?fields=spreadsheetId`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}` },
        rawBody: jsonBody({ requests: plan.requests }),
      },
      googleEditFetchOptions(input),
    )
  })

  if (!response.ok) {
    return failed('write', classifyEditFailure(
      response.status,
      response.body,
      input.token,
    ))
  }

  return {
    status: 'ok',
    target,
    cells: placement.cells.length,
    formats: placement.formats.length,
  }
}
