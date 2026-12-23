import { isSheetsFormula } from '#shared/utils/google-sheets-edit'
import { asRecord, asString } from '~~/server/utils/google/sheets-conditions'

type JsonRecord = Record<string, unknown>

/**
 * One live cell as a Sheets edit compares it: what was typed into it, what
 * it shows, and its number format.
 */
export interface LiveSheetCell {
  kind: 'empty' | 'text' | 'number' | 'boolean' | 'formula' | 'computed'
  text: string
  number?: number
  shown: string
  formatType: string
  pattern: string
}

const DATE_FORMAT_TYPES: ReadonlySet<string> = new Set(['DATE', 'DATE_TIME'])
const DAY_MS = 24 * 60 * 60 * 1000
const SERIAL_DAY_ZERO_MS = Date.UTC(1899, 11, 30)
const NUMBER_TOLERANCE = 1e-9
const SIGNIFICANT_DIGITS_MAX = 15

const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
const PLAIN_PERCENT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?%$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/

/**
 * The number format of a live cell. A date or time pattern counts as one
 * even when the API names its type NUMBER.
 */
function liveNumberFormat(type: string, pattern: string): SheetNumberFormat {
  const isPlainType = type === '' || type === 'NUMBER'

  return {
    formatType: isPlainType && pattern ? formatTypeOf(pattern) : type,
    pattern,
  }
}

export function readLiveCell(cell: JsonRecord): LiveSheetCell {
  const entered = asRecord(cell.userEnteredValue)
  const shown = asString(cell.formattedValue) ?? ''
  const format = asRecord(asRecord(cell.effectiveFormat)?.numberFormat)
  const base = {
    shown,
    ...liveNumberFormat(
      asString(format?.type) ?? '',
      asString(format?.pattern) ?? '',
    ),
  }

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

const MINUTES_PER_HOUR = 60
const SECONDS_PER_MINUTE = 60
const SECONDS_PER_DAY = DAY_MS / 1000
const HALF_SECOND = 0.5 / SECONDS_PER_DAY
const HOURS_PER_DAY = 24
const CLOCK_TIME = /^(\d{1,9}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?$/i

function isElapsedPattern(pattern: string): boolean {
  return /\[[hms]+\]/i.test(pattern)
}

/**
 * Whether two parts (`30:15`) are minutes and seconds: the format counts
 * minutes (`[mm]:ss`) or shows no hours (`mm:ss`).
 */
function startsWithMinutes(pattern: string): boolean {
  return pattern !== '' && !/h/i.test(pattern)
}

/**
 * The part of a day a time or a duration stands for, read the way the cell
 * shows it, or null when the text is not exactly one: `10:30` and `10:30:15`
 * by hours, `30:15` by minutes in a minute format, `10:30 PM`, and whole
 * seconds in a `[ss]` format. More than 23 hours need a duration format.
 */
export function timeToSerial(text: string, pattern: string): number | null {
  if (/\[s+\]/i.test(pattern) && /^\d{1,9}$/.test(text)) {
    return Number(text) / SECONDS_PER_DAY
  }

  const match = CLOCK_TIME.exec(text)

  if (!match) {
    return null
  }

  const [, first, second, third, period] = match
  const isMinutes = third === undefined
    && period === undefined
    && startsWithMinutes(pattern)
  const [hours, minutes, seconds] = isMinutes
    ? [0, Number(first), Number(second)]
    : [Number(first), Number(second), Number(third ?? 0)]
  const isElapsed = isElapsedPattern(pattern)
  const isInRange = seconds < SECONDS_PER_MINUTE
    && (minutes < MINUTES_PER_HOUR || (isMinutes && isElapsed))
    && (hours < HOURS_PER_DAY || isElapsed)
    && (period === undefined || (hours >= 1 && hours <= HOURS_PER_DAY / 2))

  if (!isInRange) {
    return null
  }

  const shift = period === undefined
    ? hours
    : (hours % 12) + (period.toUpperCase() === 'PM' ? 12 : 0)

  return (
    (shift * MINUTES_PER_HOUR + minutes) * SECONDS_PER_MINUTE + seconds
  ) / SECONDS_PER_DAY
}

function sameMoment(left: number, right: number): boolean {
  return Math.abs(left - right) <= HALF_SECOND + NUMBER_TOLERANCE
}

function matchesTime(before: string, live: LiveSheetCell): boolean {
  const value = live.number as number
  const serial = timeToSerial(before, live.pattern)

  if (serial === null) {
    return false
  }

  return sameMoment(
    serial,
    isElapsedPattern(live.pattern) ? value : value - Math.floor(value),
  )
}

/**
 * Whether `before` names the number of the cell in one of the forms
 * `google__drive_read_file` gives: the plain number, an ISO date, a time or
 * a duration. A percentage is read too.
 */
function matchesNumber(before: string, live: LiveSheetCell): boolean {
  const value = live.number as number

  if (PLAIN_NUMBER.test(before) && sameNumber(Number(before), value)) {
    return true
  }

  if (live.formatType === 'PERCENT' && PLAIN_PERCENT.test(before)) {
    return sameNumber(percentToNumber(before), value)
  }

  if (live.formatType === 'TIME') {
    return matchesTime(before, live)
  }

  if (!DATE_FORMAT_TYPES.has(live.formatType)) {
    return false
  }

  const serial = isoDateToSerial(before)

  return serial === null
    ? value < 1 && matchesTime(before, live)
    : sameMoment(serial, value)
}

function percentToNumber(text: string): number {
  return Number(`${text.slice(0, -1)}e-2`)
}

export type SheetCellMatch
  = 'ok' | 'value_changed' | 'hidden_value' | 'formula_cell' | 'computed_cell'

/**
 * Whether the live cell still holds the value the model sent as `before`.
 * A typed value matches as it was typed or as it is shown (`4.5`, `4,50 zł`,
 * an ISO date for a date cell). A formula matches only its own text, so a
 * change that would replace a formula always shows the formula on the card.
 * An empty `before` matches only an empty cell: a value its format hides
 * (`;;;`) or a text of invisible characters is `hidden_value`, so the user
 * never overwrites a value the card did not show.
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

  if (expected === '' || live.kind === 'empty') {
    if (expected !== '') {
      return 'value_changed'
    }

    if (live.kind === 'empty') {
      return 'ok'
    }

    return comparable(live.shown) === '' ? 'hidden_value' : 'value_changed'
  }

  const isSame = expected === comparable(live.text)
    || expected === comparable(live.shown)
    || (live.kind === 'boolean' && expected.toUpperCase() === live.text)
    || (live.kind === 'number' && matchesNumber(expected, live))

  return isSame ? 'ok' : 'value_changed'
}

function significantDigits(text: string): number {
  return text.replace(/[-.%]/g, '').replace(/^0+/, '').length
}

export interface SheetNumberFormat {
  formatType: string
  pattern: string
}

const NUMBER_FORMAT_TYPES: ReadonlySet<string> = new Set([
  'NUMBER',
  'CURRENCY',
  'PERCENT',
  'SCIENTIFIC',
])
const MOMENT_FORMAT_TYPES: ReadonlySet<string> = new Set([
  ...DATE_FORMAT_TYPES,
  'TIME',
])
const STARTS_WITH_DIGIT = /^[^\p{L}\p{N}]*\p{N}/u
const STARTS_WITH_UNIT = /^\p{L}{2,3}\.?\s*[-\u2212]?\d[\d\s.,'\u2019]*$/u
const LOOKS_NUMERIC
  = /^[-\u2212(]?\s*\p{Sc}?\s*[-\u2212]?\d[\d\s.,'\u2019:/-]*(?:\p{Sc}|%)?\)?$/u
const LEADING_ZERO_CODE = /^0\d+$/
const PERCENT_WITHOUT_SIGN_MAX = 1

/**
 * The number a text is in a cell of this format, or null when it is not
 * exactly one. A bare number in a percent cell counts only when the current
 * value was quoted the same way (0.45 to 0.5), since 50 could mean 50% or
 * 5000%. A bare number is never a date or a time.
 */
function readTypedNumber(
  text: string,
  format: SheetNumberFormat,
  isPlainNumberQuoted: boolean,
): number | null {
  if (DATE_FORMAT_TYPES.has(format.formatType)) {
    return isoDateToSerial(text)
  }

  if (format.formatType === 'TIME') {
    return timeToSerial(text, format.pattern)
  }

  if (format.formatType === 'PERCENT' && PLAIN_PERCENT.test(text)) {
    return percentToNumber(text)
  }

  if (
    !PLAIN_NUMBER.test(text)
    || significantDigits(text) > SIGNIFICANT_DIGITS_MAX
  ) {
    return null
  }

  const number = Number(text)

  if (format.formatType !== 'PERCENT') {
    return number
  }

  return isPlainNumberQuoted && Math.abs(number) <= PERCENT_WITHOUT_SIGN_MAX
    ? number
    : null
}

/**
 * Whether a text that would be stored as text was probably meant as a
 * number, a date or a time. Such a cell looks right and is then left out of
 * every sum, so the change is refused instead. Text without digits (`n/a`)
 * is always text, and so is a label (`Week 3`) in a cell that holds text.
 */
function isUnclearText(
  text: string,
  live: LiveSheetCell,
  format: SheetNumberFormat,
  isReformatted: boolean,
): boolean {
  if (!/\p{N}/u.test(text)) {
    return false
  }

  if (live.kind === 'text' && !isReformatted) {
    return LOOKS_NUMERIC.test(text)
      && !LOOKS_NUMERIC.test(comparable(live.text))
      && !LEADING_ZERO_CODE.test(text)
  }

  if (live.kind === 'number' || MOMENT_FORMAT_TYPES.has(format.formatType)) {
    return true
  }

  if (NUMBER_FORMAT_TYPES.has(format.formatType)) {
    return STARTS_WITH_DIGIT.test(text) || STARTS_WITH_UNIT.test(text)
  }

  return LOOKS_NUMERIC.test(text)
    && !LEADING_ZERO_CODE.test(text)
    && !(/^\d+$/.test(text) && significantDigits(text) > SIGNIFICANT_DIGITS_MAX)
}

const SHOWN_NUMBER = /\d(?:[\d\s.,'\u2019]*\d)?/
const DOT_GROUPED = /^-?[1-9]\d{0,2}\.\d{3}%?$/

/**
 * A shown number by its decimal mark. The other mark, a space or an
 * apostrophe can only group digits: the last group has three, and a grouped
 * number never starts with 0, so `0,00` is not 000.
 */
const SHOWN_WITH_DOT = new RegExp(
  '^(?:\\d+|[1-9]\\d{0,2}(?:[,\\s\'\\u2019]\\d{2,3})*'
  + '[,\\s\'\\u2019]\\d{3})(?:\\.\\d+)?$',
)
const SHOWN_WITH_COMMA = new RegExp(
  '^(?:\\d+|[1-9]\\d{0,2}(?:[.\\s\'\\u2019]\\d{2,3})*'
  + '[.\\s\'\\u2019]\\d{3})(?:,\\d+)?$',
)

type DecimalMark = 'dot' | 'comma' | 'any' | 'unknown'

/**
 * Whether a shown number, read with this decimal mark, is the number of the
 * cell to the digits it shows.
 */
function isShownWith(
  mark: '.' | ',',
  shown: string,
  value: number,
): boolean {
  if (!(mark === '.' ? SHOWN_WITH_DOT : SHOWN_WITH_COMMA).test(shown)) {
    return false
  }

  const digits = shown
    .replace(mark === '.' ? /[,\s'\u2019]/g : /[.\s'\u2019]/g, '')
    .replace(',', '.')
  const decimals = digits.split('.')[1]?.length ?? 0

  return Math.abs(Number(digits) - Math.abs(value))
    <= 0.5 / 10 ** decimals + NUMBER_TOLERANCE * Math.max(1, Math.abs(value))
}

/**
 * The decimal mark a number cell is shown with, found by comparing the shown
 * text with the number itself: 1200 shown as `1.200` uses a comma, 1200 shown
 * as `1.2` (a format that scales) uses neither, and 5 shown as `5` fits both.
 */
function shownDecimalMark(live: LiveSheetCell): DecimalMark {
  const shown = SHOWN_NUMBER.exec(live.shown)?.[0]

  if (shown === undefined) {
    return 'unknown'
  }

  const value = (live.number as number) * (live.shown.includes('%') ? 100 : 1)
  const fitsDot = isShownWith('.', shown, value)
  const fitsComma = isShownWith(',', shown, value)

  if (fitsDot && fitsComma) {
    return 'any'
  }

  if (fitsDot) {
    return 'dot'
  }

  return fitsComma ? 'comma' : 'unknown'
}

/**
 * Whether people read `1.300` as 1300 in a spreadsheet with this locale
 * (`de_DE`, `es_ES`, `it_IT`). An unknown locale counts as one that does.
 */
export function groupsWithDots(locale: string | undefined): boolean {
  if (!locale) {
    return true
  }

  try {
    return new Intl.NumberFormat(locale.replaceAll('_', '-'))
      .formatToParts(1_234_567)
      .some(part => part.type === 'group' && part.value === '.')
  } catch {
    return true
  }
}

/**
 * Whether a new number is written in a notation the user can read as another
 * number. In a cell that shows 1200 as `1.200`, or an empty cell of a German
 * spreadsheet, a new `1.300` would become 1.3 while the card reads as 1300.
 * When the current value was quoted as it is shown, the new one is probably
 * meant the same way.
 */
function isUnclearNotation(
  change: { before: string, after: string },
  live: LiveSheetCell,
  hasDotGroups: boolean,
): boolean {
  const isPlainNumberCell = live.kind === 'number'
    && !MOMENT_FORMAT_TYPES.has(live.formatType)
    && live.formatType !== 'SCIENTIFIC'
  const mark = isPlainNumberCell ? shownDecimalMark(live) : 'any'

  if (mark === 'dot') {
    return false
  }

  const before = comparable(change.before)
  const after = change.after.trim()

  if (DOT_GROUPED.test(after) && (hasDotGroups || mark !== 'any')) {
    return true
  }

  const isQuotedExactly = mark === 'any'
    || before === comparable(live.text)
    || matchesNumber(before, live)

  if (isQuotedExactly) {
    return false
  }

  return mark === 'unknown'
    || (after.includes('.')
      && (SHOWN_NUMBER.exec(before)?.[0].includes('.') ?? false))
}

/**
 * The typed value a new cell text becomes, or null when it is not clear
 * which one is meant (`isUnclearText`, `isUnclearNotation`). `newFormat` is
 * the number format the same call gives the cell; it decides instead of the
 * current one. An empty text clears the cell. Text that starts with `=` is a
 * formula. `hasDotGroups` says that the locale of the spreadsheet groups
 * thousands with dots (`groupsWithDots`). A cell formatted as text keeps the
 * text as it is. Everything else is a number a cell of that format holds
 * exactly, TRUE or FALSE, or text, so nothing else can be read as a formula.
 */
export function cellValueToWrite(
  change: { before: string, after: string },
  live: LiveSheetCell,
  newFormat: SheetNumberFormat | null = null,
  hasDotGroups = false,
): JsonRecord | null {
  const { after } = change

  if (after === '') {
    return {}
  }

  if (isSheetsFormula(after)) {
    return { userEnteredValue: { formulaValue: after } }
  }

  const format = newFormat ?? live

  if (format.formatType === 'TEXT') {
    return { userEnteredValue: { stringValue: after } }
  }

  const text = after.trim()
  const number = readTypedNumber(
    text,
    format,
    newFormat === null && PLAIN_NUMBER.test(change.before.trim()),
  )

  if (number !== null) {
    return isUnclearNotation(change, live, hasDotGroups)
      ? null
      : { userEnteredValue: { numberValue: number } }
  }

  if (text === 'TRUE' || text === 'FALSE') {
    return { userEnteredValue: { boolValue: text === 'TRUE' } }
  }

  return isUnclearText(text, live, format, newFormat !== null)
    ? null
    : { userEnteredValue: { stringValue: after } }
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
