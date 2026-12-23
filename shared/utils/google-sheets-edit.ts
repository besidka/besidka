import { hasUnsafeDocsCharacter } from '#shared/utils/google-docs-edit'
import { GOOGLE_TOOL_NAME_PREFIX } from '#shared/utils/google-tool-approvals'

export const GOOGLE_SHEETS_EDIT_TOOL_NAME
  = `${GOOGLE_TOOL_NAME_PREFIX}sheets_edit`

export const GOOGLE_SHEETS_EDIT_MAX_CHANGES = 100
export const GOOGLE_SHEETS_TAB_MAX_UNITS = 100
export const GOOGLE_SHEETS_CELL_MAX_UNITS = 2000
export const GOOGLE_SHEETS_FORMAT_MAX_UNITS = 60
export const GOOGLE_SHEETS_EDIT_INPUT_MAX_BYTES = 48 * 1024
export const GOOGLE_SHEETS_AUTOMATIC_FORMAT = 'General'

const MAX_COLUMNS = 18_278
const MAX_ROWS = 10_000_000
const LETTERS_IN_ALPHABET = 26
const LETTER_CODE_BASE = 64

/**
 * A rectangle of a sheet as the Sheets API counts it: zero-based, the end
 * is exclusive, and a missing end runs to the end of the sheet.
 */
export interface GoogleSheetsArea {
  startRow: number
  endRow?: number
  startColumn: number
  endColumn: number
}

export interface GoogleSheetsSetCellChange {
  type: 'set_cell'
  tab: string
  cell: string
  row: number
  column: number
  before: string
  after: string
}

export interface GoogleSheetsSetFormatChange {
  type: 'set_format'
  tab: string
  range: string
  area: GoogleSheetsArea
  format: string
}

export type GoogleSheetsChange
  = | GoogleSheetsSetCellChange
    | GoogleSheetsSetFormatChange

export type GoogleSheetsValidation<Value>
  = | { ok: true, value: Value }
    | { ok: false, message: string }

export const GOOGLE_SHEETS_REFUSAL_TEXT = {
  noChanges: 'Send at least one change.',
  tooManyChanges: `Send at most ${GOOGLE_SHEETS_EDIT_MAX_CHANGES} changes at `
    + 'once.',
  tooLarge: 'The changes are too long for one call. Send fewer at once.',
  badTab: 'Name the tab exactly as it is in the spreadsheet.',
  badCell: 'Name one cell in A1 notation, such as B4.',
  badRange: 'Name one range in A1 notation, such as D2:D70, D2:D or D:D.',
  valueTooLong: 'A cell value must be at most '
    + `${GOOGLE_SHEETS_CELL_MAX_UNITS} characters.`,
  notText: 'Send before and after as text. Use an empty text for an empty '
    + 'cell.',
  unsafeText: 'The text contains a control or invisible character that '
    + 'Google Sheets would not show. Remove it.',
  sameValue: 'The new value is the same as the current one. To turn a text '
    + 'into a real number or time, write it in another form, such as 4.50 '
    + 'or 09:00:00.',
  sameCell: 'Another change already sets this cell. Send one change for '
    + 'each cell.',
  badFormula: 'This formula uses a function Besidka does not write. Only '
    + 'calculation, lookup, date and text functions are allowed, and none '
    + 'that load data from the internet, open a link or run a script.',
  badFormat: 'Send a number format pattern, such as 0.00 or #,##0.00, or '
    + `${GOOGLE_SHEETS_AUTOMATIC_FORMAT} to show numbers as they were typed.`,
} as const

/**
 * The functions a written formula may call. An allowlist, because a sheet
 * runs a formula on its own: IMPORTXML, IMPORTDATA, IMAGE and the like
 * fetch an address, which can carry cell values out of the spreadsheet,
 * HYPERLINK hides an address behind a label, and any other unknown name can
 * be a script the user added.
 */
const FORMULA_FUNCTIONS: ReadonlySet<string> = new Set((
  'ABS ADDRESS AND ARRAYFORMULA ARRAY_CONSTRAIN AVERAGE AVERAGEA AVERAGEIF '
  + 'AVERAGEIFS CEILING CEILING.MATH CHAR CHOOSE CHOOSECOLS CHOOSEROWS CLEAN '
  + 'CODE COLUMN COLUMNS CONCAT CONCATENATE CONVERT CORREL COUNT COUNTA '
  + 'COUNTBLANK COUNTIF COUNTIFS COUNTUNIQUE COUNTUNIQUEIFS DATE DATEDIF '
  + 'DATEVALUE DAY DAYS DAYS360 DIVIDE DOLLAR EDATE EOMONTH EQ ERROR.TYPE '
  + 'EVEN EXACT EXP FALSE FILTER FIND FIXED FLATTEN FLOOR FLOOR.MATH FORECAST '
  + 'FREQUENCY FV GT GTE HLOOKUP HOUR HSTACK IF IFERROR IFNA IFS INDEX INT '
  + 'IPMT IRR ISBLANK ISDATE ISERR ISERROR ISEVEN ISFORMULA ISLOGICAL ISNA '
  + 'ISNONTEXT ISNUMBER ISODD ISOWEEKNUM ISTEXT JOIN LARGE LEFT LEN LN LOG '
  + 'LOG10 LOOKUP LOWER LT LTE MATCH MAX MAXA MAXIFS MEDIAN MID MIN MINA '
  + 'MINIFS MINUS MINUTE MOD MODE MONTH MROUND MULTIPLY N NA NE '
  + 'NETWORKDAYS NETWORKDAYS.INTL NOT NOW NPER NPV ODD OR PERCENTILE '
  + 'PERCENTRANK PI PMT POW POWER PPMT PRODUCT PROPER PV QUARTILE QUERY '
  + 'QUOTIENT RANK RATE REGEXEXTRACT REGEXMATCH REGEXREPLACE REPLACE REPT '
  + 'RIGHT ROUND ROUNDDOWN ROUNDUP ROW ROWS SEARCH SECOND SEQUENCE SIGN '
  + 'SMALL SORT SORTN SPLIT SQRT STDEV STDEVP SUBSTITUTE SUBTOTAL SUM SUMIF '
  + 'SUMIFS SUMPRODUCT SUMSQ SWITCH T TEXT TEXTJOIN TIME TIMEVALUE TOCOL '
  + 'TODAY TOROW TO_DATE TO_DOLLARS TO_PERCENT TO_PURE_NUMBER TO_TEXT '
  + 'TRANSPOSE TREND TRIM TRUE TRUNC UMINUS UNIQUE UPLUS UPPER VALUE VAR '
  + 'VARP VLOOKUP VSTACK WEEKDAY WEEKNUM WORKDAY WORKDAY.INTL WRAPCOLS '
  + 'WRAPROWS XLOOKUP XMATCH XOR YEAR YEARFRAC'
).split(' '))

function refuse<Value>(message: string): GoogleSheetsValidation<Value> {
  return { ok: false, message }
}

function columnIndex(letters: string): number {
  let column = 0

  for (const letter of letters) {
    column = column * LETTERS_IN_ALPHABET
      + (letter.charCodeAt(0) - LETTER_CODE_BASE)
  }

  return column - 1
}

const CELL_SHAPE = /^([A-Z]{1,3})([1-9]\d{0,7})$/
const COLUMN_SHAPE = /^[A-Z]{1,3}$/

function normalizeReference(value: string): string {
  return value.trim().replace(/\$/g, '').toUpperCase()
}

function parseCorner(text: string): { row: number, column: number } | null {
  const match = CELL_SHAPE.exec(text)

  if (!match) {
    return null
  }

  const row = Number(match[2]) - 1
  const column = columnIndex(match[1] as string)

  return row < MAX_ROWS && column < MAX_COLUMNS ? { row, column } : null
}

/**
 * An A1 range without its tab name: one cell (`B4`), a rectangle
 * (`B4:D9`), a column from a row down (`D2:D`) or whole columns (`D:F`).
 * Anything else is null.
 */
export function parseSheetsArea(range: string): GoogleSheetsArea | null {
  const [first = '', second, ...rest] = normalizeReference(range).split(':')

  if (rest.length > 0) {
    return null
  }

  const start = parseCorner(first)

  if (second === undefined) {
    return start
      ? {
        startRow: start.row,
        endRow: start.row + 1,
        startColumn: start.column,
        endColumn: start.column + 1,
      }
      : null
  }

  const end = parseCorner(second)

  if (start && end) {
    return {
      startRow: Math.min(start.row, end.row),
      endRow: Math.max(start.row, end.row) + 1,
      startColumn: Math.min(start.column, end.column),
      endColumn: Math.max(start.column, end.column) + 1,
    }
  }

  if (!COLUMN_SHAPE.test(second)) {
    return null
  }

  const lastColumn = columnIndex(second)
  const firstColumn = start?.column
    ?? (COLUMN_SHAPE.test(first) ? columnIndex(first) : null)

  if (firstColumn === null) {
    return null
  }

  return {
    startRow: start?.row ?? 0,
    startColumn: Math.min(firstColumn, lastColumn),
    endColumn: Math.max(firstColumn, lastColumn) + 1,
  }
}

const FORMULA_QUOTED = /"(?:[^"]|"")*"|'(?:[^']|'')*'/g
const FORMULA_CALL = /([\p{L}\p{N}\p{M}_.$\\]+)\s*\(/gu
const FORMULA_CHARACTERS
  = /^[\p{L}\p{N}\p{M}\s_.$\\+\-*/^&=<>(),;:!%{}#@?~]*$/u
const FORMULA_UNCLEAR_BRACKET = /\/\*|[})%#@!?~]\s*\(/

/**
 * Whether a formula calls only allowed functions. Texts and quoted tab
 * names are taken out first, in one pass from the left, so a quote of one kind
 * inside the other cannot hide a call. A quote left over, a comment, an
 * invisible character or a bracket that follows neither a function name nor
 * an operator means the formula was not understood, so it is refused.
 */
export function isAllowedSheetsFormula(formula: string): boolean {
  const code = formula
    .slice(1)
    .replace(FORMULA_QUOTED, ' 0 ')

  const isUnderstood = code.trim().length > 0
    && FORMULA_CHARACTERS.test(code)
    && !FORMULA_UNCLEAR_BRACKET.test(code)

  if (!isUnderstood) {
    return false
  }

  return [...code.matchAll(FORMULA_CALL)].every((call) => {
    return FORMULA_FUNCTIONS.has((call[1] as string).toUpperCase())
  })
}

export function isSheetsFormula(value: string): boolean {
  return value.startsWith('=')
}

function validateTab(tab: unknown): GoogleSheetsValidation<string> {
  return typeof tab === 'string'
    && tab.trim().length > 0
    && tab.length <= GOOGLE_SHEETS_TAB_MAX_UNITS
    && !hasUnsafeDocsCharacter(tab)
    ? { ok: true, value: tab }
    : refuse(GOOGLE_SHEETS_REFUSAL_TEXT.badTab)
}

function validateValue(value: unknown): GoogleSheetsValidation<string> {
  if (typeof value !== 'string') {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.notText)
  }

  const normalized = value.replace(/\r\n?/g, '\n')

  if (normalized.length > GOOGLE_SHEETS_CELL_MAX_UNITS) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.valueTooLong)
  }

  return hasUnsafeDocsCharacter(normalized)
    ? refuse(GOOGLE_SHEETS_REFUSAL_TEXT.unsafeText)
    : { ok: true, value: normalized }
}

function validateSetCell(
  record: Record<string, unknown>,
  tab: string,
): GoogleSheetsValidation<GoogleSheetsChange> {
  const cell = typeof record.cell === 'string'
    ? normalizeReference(record.cell)
    : ''
  const position = parseCorner(cell)

  if (!position) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.badCell)
  }

  const before = validateValue(record.before)

  if (!before.ok) {
    return before
  }

  const after = validateValue(record.after)

  if (!after.ok) {
    return after
  }

  if (before.value === after.value) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.sameValue)
  }

  if (isSheetsFormula(after.value) && !isAllowedSheetsFormula(after.value)) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.badFormula)
  }

  return {
    ok: true,
    value: {
      type: 'set_cell',
      tab,
      cell,
      ...position,
      before: before.value,
      after: after.value,
    },
  }
}

function validateSetFormat(
  record: Record<string, unknown>,
  tab: string,
): GoogleSheetsValidation<GoogleSheetsChange> {
  const range = typeof record.range === 'string'
    ? normalizeReference(record.range)
    : ''
  const area = parseSheetsArea(range)

  if (!area) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.badRange)
  }

  const format = typeof record.format === 'string' ? record.format.trim() : ''
  const isRefused = format.length === 0
    || format.length > GOOGLE_SHEETS_FORMAT_MAX_UNITS
    || /[\n\t]/.test(format)
    || hasUnsafeDocsCharacter(format)

  if (isRefused) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.badFormat)
  }

  const isAutomatic = ['general', 'automatic'].includes(format.toLowerCase())

  return {
    ok: true,
    value: {
      type: 'set_format',
      tab,
      range,
      area,
      format: isAutomatic ? GOOGLE_SHEETS_AUTOMATIC_FORMAT : format,
    },
  }
}

function validateChange(
  change: unknown,
): GoogleSheetsValidation<GoogleSheetsChange> {
  if (typeof change !== 'object' || change === null) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.noChanges)
  }

  const record = change as Record<string, unknown>
  const tab = validateTab(record.tab)

  if (!tab.ok) {
    return tab
  }

  if (record.type === 'set_cell') {
    return validateSetCell(record, tab.value)
  }

  return record.type === 'set_format'
    ? validateSetFormat(record, tab.value)
    : refuse(GOOGLE_SHEETS_REFUSAL_TEXT.noChanges)
}

/**
 * The changes of a Sheets edit call, checked and normalized. The same check
 * runs for the approval card and for the call itself, so the card never
 * shows a change the call would read differently.
 */
export function validateSheetsEditChanges(
  changes: unknown,
): GoogleSheetsValidation<GoogleSheetsChange[]> {
  if (!Array.isArray(changes) || changes.length === 0) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.noChanges)
  }

  if (changes.length > GOOGLE_SHEETS_EDIT_MAX_CHANGES) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.tooManyChanges)
  }

  const bytes = new TextEncoder().encode(JSON.stringify(changes)).byteLength

  if (bytes > GOOGLE_SHEETS_EDIT_INPUT_MAX_BYTES) {
    return refuse(GOOGLE_SHEETS_REFUSAL_TEXT.tooLarge)
  }

  const validated: GoogleSheetsChange[] = []
  const cells = new Set<string>()

  for (const [index, change] of changes.entries()) {
    const result = validateChange(change)

    if (!result.ok) {
      return refuse(`Change ${index + 1}: ${result.message}`)
    }

    if (result.value.type === 'set_cell') {
      const key = `${result.value.tab.toLowerCase()}!${result.value.cell}`

      if (cells.has(key)) {
        return refuse(
          `Change ${index + 1}: ${GOOGLE_SHEETS_REFUSAL_TEXT.sameCell}`,
        )
      }

      cells.add(key)
    }

    validated.push(result.value)
  }

  return { ok: true, value: validated }
}

export interface GoogleSheetsApprovalChangeView {
  type: GoogleSheetsChange['type']
  place: string
  before: string
  after: string
}

export interface GoogleSheetsApprovalView {
  kind: 'sheets-edit'
  changes: GoogleSheetsApprovalChangeView[]
}

function describeSheetsChangeForCard(
  change: GoogleSheetsChange,
): GoogleSheetsApprovalChangeView {
  if (change.type === 'set_cell') {
    return {
      type: 'set_cell',
      place: `${change.tab}, ${change.cell}`,
      before: change.before,
      after: change.after,
    }
  }

  return {
    type: 'set_format',
    place: `${change.tab}, ${change.range}`,
    before: '',
    after: change.format,
  }
}

/**
 * The approval card of a Sheets edit, read from the stored tool input, or
 * null for any other tool or an input the call would refuse. The current
 * value on the card is the model's quote: the call checks it against the
 * live cell and changes nothing when it does not match.
 */
export function readSheetsApprovalView(
  toolName: unknown,
  input: unknown,
): GoogleSheetsApprovalView | null {
  const isSheetsEdit = typeof toolName === 'string'
    && toolName.toLowerCase() === GOOGLE_SHEETS_EDIT_TOOL_NAME

  if (!isSheetsEdit || typeof input !== 'object' || input === null) {
    return null
  }

  const changes = validateSheetsEditChanges(
    (input as Record<string, unknown>).changes,
  )

  return changes.ok
    ? {
      kind: 'sheets-edit',
      changes: changes.value.map(describeSheetsChangeForCard),
    }
    : null
}
