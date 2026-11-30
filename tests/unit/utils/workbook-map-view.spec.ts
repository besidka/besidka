import { describe, expect, it } from 'vitest'
import { renderWorkbookMap } from '@besidka/doc-renderer/workbook-map'
import type {
  WorkbookModel,
  WorkbookSheet,
} from '@besidka/doc-renderer/workbook-map'
import {
  WORKBOOK_VIEW_COLUMN_LIMIT,
  WORKBOOK_VIEW_ROW_LIMIT,
  parseWorkbookMap,
  splitWorkbookMapCsvLine,
} from '../../../app/utils/workbook-map-view'

function sheet(overrides: Partial<WorkbookSheet> = {}): WorkbookSheet {
  return {
    name: 'Sales',
    visibility: 'visible',
    frozenRows: 0,
    frozenColumns: 0,
    mergedRanges: [],
    cells: [],
    validations: [],
    conditionalRules: [],
    notes: [],
    notRead: {
      charts: 0,
      images: 0,
      pivotTables: 0,
      colorScales: 0,
      dataBars: 0,
      iconSets: 0,
      hyperlinks: 0,
    },
    cuts: [],
    ...overrides,
  }
}

function model(sheets: WorkbookSheet[]): WorkbookModel {
  return {
    names: [{ name: 'TaxRate', refersTo: '=Sales!$C$1' }],
    sheets,
    sheetsTotal: sheets.length,
  }
}

const salesSheet = sheet({
  usedRange: 'A1:C3',
  frozenRows: 1,
  cells: [
    { row: 1, column: 1, value: 'Item' },
    { row: 1, column: 2, value: 'Price' },
    { row: 1, column: 3, value: 'Total' },
    { row: 2, column: 1, value: 'Pen, "blue"' },
    { row: 2, column: 2, value: '1.5', numberFormat: '0.00' },
    {
      row: 2,
      column: 3,
      value: '3',
      formula: '=B2*2',
      numberFormat: '0.00',
    },
    { row: 3, column: 1, value: 'Ink' },
    { row: 3, column: 3, value: '8', formula: '=B3*2' },
  ],
  notes: [{ address: 'A1', text: 'Header row' }],
})

describe('utils/workbook-map-view', () => {
  describe('splitWorkbookMapCsvLine', () => {
    it('splits plain, quoted and empty fields', () => {
      expect(splitWorkbookMapCsvLine('2,"Pen, ""blue""",,3')).toEqual([
        '2',
        'Pen, "blue"',
        '',
        '3',
      ])
    })

    it('keeps the rest of a line cut inside a quoted field', () => {
      expect(splitWorkbookMapCsvLine('2,"abc')).toEqual(['2', 'abc'])
    })
  })

  describe('parseWorkbookMap', () => {
    it('reads a real map: values, formulas, formats and notes', () => {
      const { text } = renderWorkbookMap(model([salesSheet]))
      const view = parseWorkbookMap(text)

      expect(view).not.toBeNull()
      expect(view?.sheets).toHaveLength(1)
      expect(view?.notes).toEqual([])
      expect(view?.names).toEqual(['TaxRate = Sales!$C$1'])

      const [sales] = view?.sheets ?? []

      expect(sales?.name).toBe('Sales')
      expect(sales?.facts.join(' ')).toContain('Used range A1:C3')
      expect(sales?.columns).toEqual(['A', 'B', 'C'])
      expect(sales?.rows).toEqual([
        { row: 1, cells: ['Item', 'Price', 'Total'] },
        { row: 2, cells: ['Pen, "blue"', '1.5', '3'] },
        { row: 3, cells: ['Ink', '', '8'] },
      ])
      expect(sales?.totalRows).toBe(3)

      const titles = sales?.sections.map(({ title }) => title)

      expect(titles).toEqual(['Formulas', 'Number formats', 'Notes'])

      const formulas = sales?.sections.find(({ title }) => {
        return title === 'Formulas'
      })

      expect(formulas?.lines.join('\n')).toContain('=B2*2')
      expect(formulas?.lines.every(line => !line.startsWith('- ')))
        .toBe(true)
    })

    it('drops the legend written for the model', () => {
      const { text } = renderWorkbookMap(model([salesSheet]))
      const view = parseWorkbookMap(text)

      expect(JSON.stringify(view)).not.toContain('How to read this map')
    })

    it('reads several sheets in order', () => {
      const { text } = renderWorkbookMap(model([
        salesSheet,
        sheet({
          name: 'Costs',
          cells: [{ row: 1, column: 1, value: 'Rent' }],
        }),
      ]))
      const view = parseWorkbookMap(text)

      expect(view?.sheets.map(({ name }) => name)).toEqual(['Sales', 'Costs'])
    })

    it('reads an empty sheet without a values table', () => {
      const { text } = renderWorkbookMap(model([sheet({ name: 'Blank' })]))
      const view = parseWorkbookMap(text)

      expect(view?.sheets[0]?.rows).toEqual([])
      expect(view?.sheets[0]?.facts).toContain('Empty.')
    })

    it('keeps the note about sheets that were not included', () => {
      const { text } = renderWorkbookMap({
        names: [],
        sheets: [salesSheet],
        sheetsTotal: 3,
      })

      expect(parseWorkbookMap(text)?.notes).toEqual([
        '[Only the first 1 of 3 sheets are included.]',
      ])
    })

    it('keeps the cut note of a values table', () => {
      const text = [
        '# Workbook map',
        '## Sheet: Big',
        '### Values',
        '#,A',
        '1,x',
        '(values cut after row 1: 9 more rows not shown)',
      ].join('\n')

      expect(parseWorkbookMap(text)?.sheets[0]?.valuesNote).toBe(
        '(values cut after row 1: 9 more rows not shown)',
      )
    })

    it('flags a map that hit the size limit', () => {
      const { text } = renderWorkbookMap(
        model([sheet({
          cells: Array.from({ length: 200 }, (_value, index) => {
            return { row: index + 1, column: 1, value: 'x'.repeat(40) }
          }),
        })]),
        { maxBytes: 1500 },
      )
      const view = parseWorkbookMap(text)

      expect(view?.isTruncated || (view?.sheets[0]?.valuesNote ?? '')
        .includes('cut')).toBe(true)
    })

    it('limits the rows and columns it keeps and says how many there were',
      () => {
        const header = ['#', ...Array.from({ length: 60 }, (_value, index) => {
          return `C${index}`
        })]
        const rows = Array.from({ length: 600 }, (_value, index) => {
          return [String(index + 1), ...Array.from({ length: 60 }, () => 'v')]
            .join(',')
        })
        const view = parseWorkbookMap([
          '# Workbook map',
          '## Sheet: Wide',
          '### Values',
          header.join(','),
          ...rows,
        ].join('\n'))
        const wide = view?.sheets[0]

        expect(wide?.rows).toHaveLength(WORKBOOK_VIEW_ROW_LIMIT)
        expect(wide?.columns).toHaveLength(WORKBOOK_VIEW_COLUMN_LIMIT)
        expect(wide?.rows[0]?.cells).toHaveLength(WORKBOOK_VIEW_COLUMN_LIMIT)
        expect(wide?.totalRows).toBe(600)
        expect(wide?.totalColumns).toBe(60)
      })

    it.each([
      ['plain text', 'A1: 1\nB1: 2'],
      ['empty text', ''],
      ['the title only', '# Workbook map'],
      ['a values table with a bad header', [
        '# Workbook map',
        '## Sheet: S',
        '### Values',
        'A,B',
        '1,x',
      ].join('\n')],
      ['a values table with a stray line', [
        '# Workbook map',
        '## Sheet: S',
        '### Values',
        '#,A',
        'not a row',
      ].join('\n')],
    ])('answers null for %s', (_name, text) => {
      expect(parseWorkbookMap(text)).toBeNull()
    })

    it('does not treat HTML in a cell as markup', () => {
      const view = parseWorkbookMap([
        '# Workbook map',
        '## Sheet: S',
        '### Values',
        '#,A',
        '1,<img src=x onerror=alert(1)>',
      ].join('\n'))

      expect(view?.sheets[0]?.rows[0]?.cells[0])
        .toBe('<img src=x onerror=alert(1)>')
    })
  })
})
