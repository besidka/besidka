import { isSheetsFormula } from '#shared/utils/google-sheets-edit'
import { asRecord, asString } from '~~/server/utils/google/sheets-conditions'

type JsonRecord = Record<string, unknown>

/**
 * One live cell as a Sheets edit compares it: what was typed into it, what
 * it shows, and the type of its number format.
 */
export interface LiveSheetCell {
  kind: 'empty' | 'text' | 'number' | 'boolean' | 'formula' | 'computed'
  text: string
  number?: number
  shown: string
  formatType: string
}

const DATE_FORMAT_TYPES: ReadonlySet<string> = new Set(['DATE', 'DATE_TIME'])
const DAY_MS = 24 * 60 * 60 * 1000
const SERIAL_DAY_ZERO_MS = Date.UTC(1899, 11, 30)
const NUMBER_TOLERANCE = 1e-9
const SIGNIFICANT_DIGITS_MAX = 15

const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
const PLAIN_PERCENT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?%$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/

export function readLiveCell(cell: JsonRecord): LiveSheetCell {
  const entered = asRecord(cell.userEnteredValue)
  const shown = asString(cell.formattedValue) ?? ''
  const format = asRecord(asRecord(cell.effectiveFormat)?.numberFormat)
  const base = { shown, formatType: asString(format?.type) ?? '' }

  if (!entered) {
    return asRecord(cell.effectiveValue)
      ? { ...base, kind: 'computed', text: shown }
      : { ...base, kind: 'empty', text: '' }
  }

  const formula = asString(entered.formulaValue)

  if (formula !== undefined) {
    return { ...base, kind: 'formula', text: formula }
  }

  if (typeof entered.numberValue === 'number') {
    return {
      ...base,
      kind: 'number',
      text: String(entered.numberValue),
      number: entered.numberValue,
    }
  }

  if (typeof entered.boolValue === 'boolean') {
    return {
      ...base,
      kind: 'boolean',
      text: entered.boolValue ? 'TRUE' : 'FALSE',
    }
  }

  const text = asString(entered.stringValue) ?? shown

  return { ...base, kind: text === '' ? 'empty' : 'text', text }
}

/**
 * The text without what a model never sees or copies exactly: invisible and
 * control characters and runs of white space.
 */
function comparable(text: string): string {
  return text
    .replace(/(?!\s)[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

function sameNumber(left: number, right: number): boolean {
  return Math.abs(left - right)
    <= NUMBER_TOLERANCE * Math.max(1, Math.abs(left), Math.abs(right))
}

/**
 * The serial number Sheets keeps for an ISO date, with an optional time, or
 * null for any other text and for a date that does not exist.
 */
export function isoDateToSerial(text: string): number | null {
  const match = ISO_DATE.exec(text.trim())

  if (!match) {
    return null
  }

  const [year, month, day, hour, minute, second] = match
    .slice(1)
    .map(part => Number(part ?? 0)) as [
    number, number, number, number, number, number,
  ]
  const time = Date.UTC(year, month - 1, day, hour, minute, second)
  const date = new Date(time)
  const isReal = date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    && hour < 24
    && minute < 60
    && second < 60

  return isReal ? (time - SERIAL_DAY_ZERO_MS) / DAY_MS : null
}

function matchesNumber(before: string, live: LiveSheetCell): boolean {
  const value = live.number as number

  if (PLAIN_NUMBER.test(before)) {
    return sameNumber(Number(before), value)
  }

  const serial = DATE_FORMAT_TYPES.has(live.formatType)
    ? isoDateToSerial(before)
    : null

  return serial !== null && sameNumber(serial, value)
}

export type SheetCellMatch
  = 'ok' | 'value_changed' | 'formula_cell' | 'computed_cell'

/**
 * Whether the live cell still holds the value the model sent as `before`.
 * A typed value matches as it was typed or as it is shown (`4.5`, `4,50 zł`,
 * an ISO date for a date cell). A formula matches only its own text, so a
 * change that would replace a formula always shows the formula on the card.
 */
export function matchesLiveCell(
  before: string,
  live: LiveSheetCell,
): SheetCellMatch {
  if (live.kind === 'computed') {
    return 'computed_cell'
  }

  const expected = comparable(before)

  if (live.kind === 'formula') {
    if (!isSheetsFormula(expected)) {
      return 'formula_cell'
    }

    return expected === comparable(live.text) ? 'ok' : 'value_changed'
  }

  const isSame = expected === comparable(live.text)
    || (live.kind !== 'empty' && expected === comparable(live.shown))
    || (live.kind === 'boolean' && expected.toUpperCase() === live.text)
    || (live.kind === 'number' && matchesNumber(expected, live))

  return isSame ? 'ok' : 'value_changed'
}

function significantDigits(text: string): number {
  return text.replace(/[-.%]/g, '').replace(/^0+/, '').length
}

/**
 * The typed value a new cell text becomes. An empty text clears the cell.
 * Text that starts with `=` is a formula. A plain number becomes a number,
 * unless the cell is formatted as text or the number has more digits than a
 * sheet keeps (an account number stays text). A percentage in a percent cell
 * and an ISO date in a date cell become the number behind them. Everything
 * else is text, so nothing else can be read as a formula.
 */
export function cellValueToWrite(
  after: string,
  live: Pick<LiveSheetCell, 'formatType'>,
): JsonRecord {
  if (after === '') {
    return {}
  }

  if (isSheetsFormula(after)) {
    return { userEnteredValue: { formulaValue: after } }
  }

  const text = after.trim()
  const isText = live.formatType === 'TEXT'
    || significantDigits(text) > SIGNIFICANT_DIGITS_MAX

  if (!isText && PLAIN_NUMBER.test(text)) {
    return { userEnteredValue: { numberValue: Number(text) } }
  }

  if (!isText && live.formatType === 'PERCENT' && PLAIN_PERCENT.test(text)) {
    return {
      userEnteredValue: { numberValue: Number(text.slice(0, -1)) / 100 },
    }
  }

  if (!isText && (text === 'TRUE' || text === 'FALSE')) {
    return { userEnteredValue: { boolValue: text === 'TRUE' } }
  }

  const serial = DATE_FORMAT_TYPES.has(live.formatType)
    ? isoDateToSerial(text)
    : null

  return {
    userEnteredValue: serial === null
      ? { stringValue: after }
      : { numberValue: serial },
  }
}

const FORMAT_LITERALS = /"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi

function formatTypeOf(pattern: string): string {
  const codes = pattern.replace(FORMAT_LITERALS, '')

  if (codes.trim() === '@') {
    return 'TEXT'
  }

  if (/[0#?]/.test(codes)) {
    if (codes.includes('%')) {
      return 'PERCENT'
    }

    if (/[0#?]E[+-]/i.test(codes)) {
      return 'SCIENTIFIC'
    }
  }

  const hasDate = /[yd]/i.test(codes)
  const hasTime = /[hs]/i.test(codes)

  if (hasDate && hasTime) {
    return 'DATE_TIME'
  }

  if (hasDate || /^m+$/i.test(codes.trim())) {
    return 'DATE'
  }

  return hasTime ? 'TIME' : 'NUMBER'
}

/**
 * The Sheets number format of a pattern. The API needs a type beside the
 * pattern, so it is read from the codes in it.
 */
export function numberFormatToWrite(pattern: string) {
  return { type: formatTypeOf(pattern), pattern }
}
