import { describe, expect, it } from 'vitest'
import {
  cellValueToWrite,
  isoDateToSerial,
  matchesLiveCell,
  numberFormatToWrite,
  readLiveCell,
} from '~~/server/utils/google/sheets-edit-values'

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

describe('cellValueToWrite', () => {
  it.each([
    ['4.5', '', { numberValue: 4.5 }],
    ['-0.25', '', { numberValue: -0.25 }],
    ['4.5', 'TEXT', { stringValue: '4.5' }],
    ['007', '', { stringValue: '007' }],
    ['12345678901234567890', '', { stringValue: '12345678901234567890' }],
    ['25%', 'PERCENT', { numberValue: 0.25 }],
    ['25%', '', { stringValue: '25%' }],
    ['TRUE', '', { boolValue: true }],
    ['2026-12-01', 'DATE', { numberValue: 46_357 }],
    ['2026-12-01', '', { stringValue: '2026-12-01' }],
    ['=SUM(A1:A2)', '', { formulaValue: '=SUM(A1:A2)' }],
    ['+IMPORTDATA("x")', '', { stringValue: '+IMPORTDATA("x")' }],
    [' =IMPORTDATA("x")', '', { stringValue: ' =IMPORTDATA("x")' }],
  ])('writes %s in a %s cell', (after, formatType, value) => {
    expect(cellValueToWrite(after, { formatType }))
      .toEqual({ userEnteredValue: value })
  })

  it('clears the cell for an empty text', () => {
    expect(cellValueToWrite('', { formatType: '' })).toEqual({})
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
