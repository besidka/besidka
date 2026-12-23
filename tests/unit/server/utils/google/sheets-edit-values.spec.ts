import { extractOfficeText } from '@besidka/doc-renderer/extract'
import { describe, expect, it } from 'vitest'
import {
  cellValueToWrite,
  groupsWithDots,
  isoDateToSerial,
  matchesLiveCell,
  numberFormatToWrite,
  readLiveCell,
} from '~~/server/utils/google/sheets-edit-values'
import type {
  LiveSheetCell,
  SheetNumberFormat,
} from '~~/server/utils/google/sheets-edit-values'
import {
  numberCell as numberCellXml,
  rowXml,
  sheetXml,
  workbookPackage,
} from '../../../../fixtures/documents/extract/workbook-builders'

function numberCell(value: number, shown: string, type = 'NUMBER') {
  return readLiveCell({
    userEnteredValue: { numberValue: value },
    formattedValue: shown,
    effectiveFormat: { numberFormat: { type } },
  })
}

describe('matchesLiveCell', () => {
  it.each([
    ['the typed number', '4.5'],
    ['the same number with more digits', '4.50'],
    ['the shown text', '4,50 zł'],
  ])('matches a number cell by %s', (_name, before) => {
    expect(matchesLiveCell(before, numberCell(4.5, '4,50 zł'))).toBe('ok')
  })

  it('refuses another number', () => {
    expect(matchesLiveCell('4.6', numberCell(4.5, '4,50 zł')))
      .toBe('value_changed')
  })

  it('matches a date cell by its ISO date', () => {
    const cell = numberCell(46_357, '12/01/2026', 'DATE')

    expect(isoDateToSerial('2026-12-01')).toBe(46_357)
    expect(matchesLiveCell('2026-12-01', cell)).toBe('ok')
    expect(matchesLiveCell('2026-12-02', cell)).toBe('value_changed')
  })

  it('matches text without regard to invisible characters', () => {
    const cell = readLiveCell({
      userEnteredValue: { stringValue: 'Two\u200B  words' },
      formattedValue: 'Two\u200B  words',
    })

    expect(matchesLiveCell('Two words', cell)).toBe('ok')
  })

  it('matches an empty cell only with an empty text', () => {
    expect(matchesLiveCell('', readLiveCell({}))).toBe('ok')
    expect(matchesLiveCell('x', readLiveCell({}))).toBe('value_changed')
    expect(matchesLiveCell('', numberCell(1, '1'))).toBe('value_changed')
  })

  it.each([
    ['a value its format hides', { numberValue: 5000 }, ''],
    ['a text of invisible characters', { stringValue: '\u200B' }, '\u200B'],
  ])('never takes %s for an empty cell', (_name, entered, shown) => {
    const cell = readLiveCell({
      userEnteredValue: entered,
      formattedValue: shown,
      effectiveFormat: { numberFormat: { type: 'NUMBER', pattern: ';;;' } },
    })

    expect(matchesLiveCell('', cell)).toBe('hidden_value')
  })

  it('tells one time from another', () => {
    const cell = numberCell(0.375, '9:00', 'TIME')

    expect(matchesLiveCell('09:00:00', cell)).toBe('ok')
    expect(matchesLiveCell('09:00:01', cell)).toBe('value_changed')
    expect(matchesLiveCell('09:01', cell)).toBe('value_changed')
  })

  it('replaces a formula only when the whole formula is quoted', () => {
    const cell = readLiveCell({
      userEnteredValue: { formulaValue: '=SUM(D2:D9)' },
      effectiveValue: { numberValue: 12 },
      formattedValue: '12',
    })

    expect(matchesLiveCell('12', cell)).toBe('formula_cell')
    expect(matchesLiveCell('=SUM(D2:D8)', cell)).toBe('value_changed')
    expect(matchesLiveCell('=SUM(D2:D9)', cell)).toBe('ok')
  })

  it('leaves a cell another formula fills alone', () => {
    const cell = readLiveCell({
      effectiveValue: { numberValue: 12 },
      formattedValue: '12',
    })

    expect(matchesLiveCell('12', cell)).toBe('computed_cell')
  })
})

describe('isoDateToSerial', () => {
  it('reads a time and refuses a date that does not exist', () => {
    expect(isoDateToSerial('1899-12-31 12:00')).toBe(1.5)
    expect(isoDateToSerial('2026-02-30')).toBeNull()
    expect(isoDateToSerial('01.12.2026')).toBeNull()
  })
})

function emptyCell(type = '', pattern = '') {
  return readLiveCell({ effectiveFormat: { numberFormat: { type, pattern } } })
}

function writtenValue(
  after: string,
  live: LiveSheetCell,
  options: { before?: string, format?: SheetNumberFormat } = {},
) {
  const { before = '', format = null } = options

  return cellValueToWrite({ before, after }, live, format)?.userEnteredValue
}

describe('cellValueToWrite', () => {
  it.each([
    ['4.5', '', { numberValue: 4.5 }],
    ['-0.25', '', { numberValue: -0.25 }],
    ['4.5', 'TEXT', { stringValue: '4.5' }],
    ['5,50', 'TEXT', { stringValue: '5,50' }],
    ['007', '', { stringValue: '007' }],
    ['12345678901234567890', '', { stringValue: '12345678901234567890' }],
    ['25%', 'PERCENT', { numberValue: 0.25 }],
    ['TRUE', '', { boolValue: true }],
    ['2026-12-01', 'DATE', { numberValue: 46_357 }],
    ['10:30', 'TIME', { numberValue: 0.4375 }],
    ['10:30 PM', 'TIME', { numberValue: 0.9375 }],
    ['=SUM(A1:A2)', '', { formulaValue: '=SUM(A1:A2)' }],
    ['+IMPORTDATA("x")', '', { stringValue: '+IMPORTDATA("x")' }],
    [' =IMPORTDATA("x")', '', { stringValue: ' =IMPORTDATA("x")' }],
    ['Q3 2026', '', { stringValue: 'Q3 2026' }],
    ['n/a', 'NUMBER', { stringValue: 'n/a' }],
  ])('writes %s in an empty %s cell', (after, type, value) => {
    expect(writtenValue(after, emptyCell(type))).toEqual(value)
  })

  it('clears the cell for an empty text', () => {
    expect(cellValueToWrite({ before: 'x', after: '' }, emptyCell()))
      .toEqual({})
  })

  it.each([
    ['a comma decimal', '5,50', numberCell(4.5, '4,50')],
    ['a currency', '$1,300.00', numberCell(1200, '$1,200.00', 'CURRENCY')],
    ['a currency in an empty cell', '1 300 zł', emptyCell('CURRENCY')],
    ['a currency code', 'USD 1,300', emptyCell('CURRENCY')],
    ['a negative in brackets', '(6)', numberCell(5, '5')],
    ['a number with its unit', '5.5 h', numberCell(5, '5')],
    ['a local date', '10.12.2025', numberCell(46_000, '09.12.2025', 'DATE')],
    ['a written date', 'December 5', emptyCell('DATE')],
    ['a bare number in a date cell', '46400', emptyCell('DATE')],
    ['a bare number in a time cell', '10.5', numberCell(0.4, '9:36', 'TIME')],
    ['a time in a number cell', '10:30', numberCell(5, '5')],
    ['an hour past the day', '30:15', emptyCell('TIME', 'hh:mm')],
    ['a bare number in a percent cell', '50', emptyCell('PERCENT')],
    ['a bare fraction in an empty percent cell', '0.5', emptyCell('PERCENT')],
    ['a percentage in a plain cell', '25%', emptyCell()],
    ['a date in a plain cell', '2026-12-01', emptyCell()],
    ['a comma decimal in a plain cell', '5,50', emptyCell()],
  ])('refuses %s', (_name, after, live) => {
    expect(cellValueToWrite({ before: '', after }, live)).toBeNull()
  })

  it('reads a bare number in a percent cell only next to one', () => {
    const live = numberCell(0.45, '45%', 'PERCENT')

    expect(writtenValue('0.5', live, { before: '0.45' }))
      .toEqual({ numberValue: 0.5 })
    expect(writtenValue('50', live, { before: '0.45' })).toBeUndefined()
    expect(writtenValue('0.5', live, { before: '45%' })).toBeUndefined()
    expect(writtenValue('50%', live, { before: '45%' }))
      .toEqual({ numberValue: 0.5 })
  })

  it.each([
    ['1.200', '1.300', numberCell(1200, '1.200')],
    ['1.200', '1.3', numberCell(1200, '1.200')],
    ['1200', '1.300', numberCell(1200, '1.200')],
    ['1.200 €', '1.300', numberCell(1200, '1.200 €', 'CURRENCY')],
    ['1.200,50', '1.300', numberCell(1200.5, '1.200,50')],
    ['4,50', '1.300', numberCell(4.5, '4,50')],
    ['-1.200', '-1.300', numberCell(-1200, '-1.200')],
    ['1.200%', '1.300%', numberCell(12, '1.200%', 'PERCENT')],
    ['1.2', '1.3', numberCell(1200, '1.2')],
    ['1.2k', '1.3', numberCell(1200, '1.2k')],
    ['1', '2', numberCell(1200, '1')],
    ['0,00 €', '1.300', numberCell(0, '0,00 €', 'CURRENCY')],
    ['0', '1.300', numberCell(0, '0,00 €', 'CURRENCY')],
    ['0,0%', '1.300%', numberCell(0, '0,0%', 'PERCENT')],
    ['0,500', '1.300', numberCell(0.5, '0,500')],
    ['1200', '1.300', numberCell(1200, '1.2')],
    ['1.234.567', '1.300', numberCell(1_234_567, '1.234.567')],
  ])('refuses %s to %s when the card would read as another number',
    (before, after, live) => {
      expect(matchesLiveCell(before, live)).toBe('ok')
      expect(cellValueToWrite({ before, after }, live)).toBeNull()
    })

  it.each([
    ['1.200', '1300', 1300, numberCell(1200, '1.200')],
    ['1200', '1300', 1300, numberCell(1200, '1.200')],
    ['1200', '1.3', 1.3, numberCell(1200, '1.200')],
    ['1200', '1.2340', 1.234, numberCell(1200, '1.200')],
    ['1.200', '1.300', 1.3, numberCell(1.2, '1.200')],
    ['1.2', '1.3', 1.3, numberCell(1.2, '1.2')],
    ['4.5', '1.300', 1.3, numberCell(4.5, '4.50')],
    ['4,50 zł', '5.5', 5.5, numberCell(4.5, '4,50 zł', 'CURRENCY')],
    ['1 200,50', '1300.5', 1300.5, numberCell(1200.5, '1 200,50')],
    ['$1,200.00', '1300', 1300, numberCell(1200, '$1,200.00', 'CURRENCY')],
    ['(1,200.00)', '-1300', -1300, numberCell(-1200, '(1,200.00)')],
    ['0.33', '0.5', 0.5, numberCell(1 / 3, '0.33')],
    ['1200', '1300', 1300, numberCell(1200, '1.2k')],
    ['0', '1.300', 1.3, numberCell(0, '0.00')],
    ['12,34,567', '1.300', 1.3, numberCell(1_234_567, '12,34,567')],
    ['5', '1.300', 1.3, numberCell(5, '5')],
    ['12.5%', '13.5%', 0.135, numberCell(0.125, '12.5%', 'PERCENT')],
    ['1.20E+03', '1300', 1300, numberCell(1200, '1.20E+03', 'SCIENTIFIC')],
  ])('writes %s to %s as %d', (before, after, value, live) => {
    expect(matchesLiveCell(before, live)).toBe('ok')
    expect(writtenValue(after, live, { before }))
      .toEqual({ numberValue: value })
  })

  it.each([
    ['5', numberCell(5, '5')],
    ['0', numberCell(0, '0')],
    ['1 200', numberCell(1200, '1 200')],
    ['', emptyCell()],
    ['n/a', readLiveCell({ userEnteredValue: { stringValue: 'n/a' } })],
  ])('reads 1.300 over "%s" only where dots do not group thousands',
    (before, live) => {
      const write = (after: string, hasDotGroups: boolean) => {
        return cellValueToWrite({ before, after }, live, null, hasDotGroups)
      }

      expect(write('1.300', true)).toBeNull()
      expect(write('1.300', false))
        .toEqual({ userEnteredValue: { numberValue: 1.3 } })
      expect(write('1.3000', true))
        .toEqual({ userEnteredValue: { numberValue: 1.3 } })
      expect(write('1300', true))
        .toEqual({ userEnteredValue: { numberValue: 1300 } })
    })

  it.each([
    ['de_DE', true],
    ['es_ES', true],
    ['it_IT', true],
    ['tr_TR', true],
    ['en_US', false],
    ['en_GB', false],
    ['uk_UA', false],
    ['pl_PL', false],
    ['de_CH', false],
    ['not a locale', true],
    [undefined, true],
  ])('knows whether %s groups thousands with dots', (locale, expected) => {
    expect(groupsWithDots(locale)).toBe(expected)
  })

  it('refuses a number written as text over other text', () => {
    const live = readLiveCell({
      userEnteredValue: { stringValue: 'open' },
      formattedValue: 'open',
    })

    expect(writtenValue('5,50', live)).toBeUndefined()
    expect(writtenValue('Week 3', live)).toEqual({ stringValue: 'Week 3' })
  })

  it('takes the format the same call sets', () => {
    const textCell = readLiveCell({
      userEnteredValue: { stringValue: '4.5' },
      formattedValue: '4.5',
      effectiveFormat: { numberFormat: { type: 'TEXT', pattern: '@' } },
    })
    const date = { formatType: 'DATE', pattern: 'yyyy-mm-dd' }

    expect(writtenValue('2026-12-23', emptyCell(), { format: date }))
      .toEqual({ numberValue: 46_379 })
    expect(writtenValue('5', textCell)).toEqual({ stringValue: '5' })
    expect(writtenValue('5', textCell, {
      format: { formatType: 'NUMBER', pattern: '0.00' },
    })).toEqual({ numberValue: 5 })
    expect(writtenValue('5,50', numberCell(4.5, '4.50'), {
      format: { formatType: 'TEXT', pattern: '@' },
    })).toEqual({ stringValue: '5,50' })
  })
})

/**
 * A number format, a value of it, and what Google Sheets shows for it.
 */
const READER_CASES: ReadonlyArray<[string, number, string]> = [
  ['0.00', 4.5, '4.50'],
  ['#,##0.00', 1234.5, '1,234.50'],
  ['0%', 0.45, '45%'],
  ['0.00E+00', 12_300, '1.23E+04'],
  ['yyyy-mm-dd', 46_357, '2026-12-01'],
  ['m/d/yyyy h:mm', 46_357.4375, '12/1/2026 10:30'],
  ['h:mm', 0.375, '9:00'],
  ['h:mm:ss', 0.123_456_789, '2:57:47'],
  ['mm:ss', 0.021_006_944_444, '30:15'],
  ['[h]:mm', 1.260_416_666_667, '30:15'],
  ['[mm]:ss', 1.260_416_666_667, '1815:00'],
  ['[ss]', 0.001_041_666_667, '90'],
]

function readValues(): string[] {
  const formats = READER_CASES.map(([pattern], index) => {
    return `<numFmt numFmtId="${200 + index}" formatCode="${pattern}"/>`
  })
  const styles = READER_CASES.map((_case, index) => {
    return `<xf numFmtId="${200 + index}"/>`
  })
  const rows = READER_CASES.map(([, value], index) => {
    return rowXml(index + 1, [numberCellXml(`A${index + 1}`, value, index)])
  })
  const extraction = extractOfficeText(workbookPackage({
    sheets: [{ name: 'Hours', xml: sheetXml({ rows: rows.join('') }) }],
    stylesXml: `<numFmts>${formats.join('')}</numFmts>`
      + `<cellXfs>${styles.join('')}</cellXfs>`,
  }), 'xlsx')

  return extraction.text.split('\n').slice(-READER_CASES.length)
}

describe('the text google__drive_read_file gives', () => {
  const values = readValues()

  it.each(READER_CASES)('names the live cell with format %s', (
    pattern,
    value,
    shown,
  ) => {
    const index = READER_CASES.findIndex(([format]) => format === pattern)
    const live = readLiveCell({
      userEnteredValue: { numberValue: value },
      formattedValue: shown,
      effectiveFormat: { numberFormat: numberFormatToWrite(pattern) },
    })

    expect(values[index]).toMatch(/^\d/)
    expect(matchesLiveCell(values[index] as string, live)).toBe('ok')
    expect(matchesLiveCell(shown, live)).toBe('ok')
  })
})

describe('numberFormatToWrite', () => {
  it.each([
    ['0.00', 'NUMBER'],
    ['#,##0.00" zł"', 'NUMBER'],
    ['0.0%', 'PERCENT'],
    ['0.00E+00', 'SCIENTIFIC'],
    ['yyyy-mm-dd', 'DATE'],
    ['yyyy-mm-dd hh:mm', 'DATE_TIME'],
    ['[h]:mm', 'TIME'],
    ['@', 'TEXT'],
    ['0 "days"', 'NUMBER'],
  ])('reads the type of %s', (pattern, type) => {
    expect(numberFormatToWrite(pattern)).toEqual({ type, pattern })
  })
})
