import type {
  WorkbookRowHeight,
  WorkbookRowStyle,
  WorkbookSheetFormatting,
} from '../workbook-map/types.ts'

/**
 * Formatting facts of one cell format (`<xf>` in `cellXfs`): whether its
 * font is bold, its font as "Name size", and its solid fill color.
 */
export interface StyleFact {
  bold: boolean
  font?: string
  fill?: string
}

interface RowTally {
  cells: number
  bold: number
  fills: Map<string, number>
}

/**
 * What one sheet pass collects for the formatting line of the workbook
 * map: the default and custom row heights, column widths, the fonts of
 * cells with a value and, per row, how many cells are bold or share a fill.
 */
export interface FormattingCollector {
  styleFacts: Map<number, StyleFact>
  defaultRowHeight?: number
  columnWidths: Map<number, number>
  rowHeights: Map<number, number>
  rows: Map<number, RowTally>
  fonts: Map<string, number>
}

export const FORMATTING_LIMITS = {
  rowsTracked: 5000,
  columnsTracked: 200,
  rowHeightRunsMax: 12,
  styledRowRunsMax: 24,
  columnWidthsMax: 40,
} as const

const SIZE_PATTERN = /^\d+(?:\.\d+)?$/

export function createFormattingCollector(
  styleFacts: Map<number, StyleFact>,
): FormattingCollector {
  return {
    styleFacts,
    columnWidths: new Map(),
    rowHeights: new Map(),
    rows: new Map(),
    fonts: new Map(),
  }
}

function readSize(value: string | undefined): number | undefined {
  if (!value || !SIZE_PATTERN.test(value)) {
    return undefined
  }

  const size = Number(value)

  return size > 0 && size < 1000 ? Math.round(size * 100) / 100 : undefined
}

/**
 * Reads the elements before `sheetData` that carry formatting:
 * `sheetFormatPr` (the default row height) and `col` (column widths).
 */
export function readFormattingStart(
  name: string,
  attributes: Record<string, string>,
  collector: FormattingCollector,
): void {
  if (name === 'sheetFormatPr') {
    collector.defaultRowHeight = readSize(attributes.defaultRowHeight)
  } else if (name === 'col') {
    const width = readSize(attributes.width)
    const first = Number.parseInt(attributes.min ?? '', 10)
    const last = Number.parseInt(attributes.max ?? '', 10)

    if (!width || !Number.isInteger(first) || !Number.isInteger(last)) {
      return
    }

    const end = Math.min(last, FORMATTING_LIMITS.columnsTracked)

    for (let column = Math.max(first, 1); column <= end; column += 1) {
      collector.columnWidths.set(column - 1, width)
    }
  }
}

export function readRowHeight(
  rowNumber: number,
  attributes: Record<string, string>,
  collector: FormattingCollector,
): void {
  const height = readSize(attributes.ht)
  const isCustom = attributes.customHeight === '1'
    || attributes.customHeight === 'true'

  if (height && isCustom && rowNumber <= FORMATTING_LIMITS.rowsTracked) {
    collector.rowHeights.set(rowNumber, height)
  }
}

export function recordCellStyle(
  rowNumber: number,
  styleIndex: number,
  hasValue: boolean,
  collector: FormattingCollector,
): void {
  const fact = collector.styleFacts.get(styleIndex)

  if (hasValue && fact?.font) {
    collector.fonts.set(fact.font, (collector.fonts.get(fact.font) ?? 0) + 1)
  }

  if (rowNumber > FORMATTING_LIMITS.rowsTracked) {
    return
  }

  const tally = collector.rows.get(rowNumber)
    ?? { cells: 0, bold: 0, fills: new Map<string, number>() }

  tally.cells += 1

  if (fact?.bold) {
    tally.bold += 1
  }

  if (fact?.fill) {
    tally.fills.set(fact.fill, (tally.fills.get(fact.fill) ?? 0) + 1)
  }

  collector.rows.set(rowNumber, tally)
}

function mostCommon<T>(counts: Map<T, number>): T | undefined {
  let best: T | undefined
  let bestCount = 0

  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key
      bestCount = count
    }
  }

  return best
}

function rowStyleOf(tally: RowTally): WorkbookRowStyle | null {
  const bold = tally.cells > 0 && tally.bold === tally.cells
  let fill: string | undefined

  for (const [color, count] of tally.fills) {
    if (count === tally.cells) {
      fill = color
    }
  }

  if (!bold && !fill) {
    return null
  }

  return { from: 0, to: 0, bold, ...(fill ? { fill } : {}) }
}

function collapseRowStyles(collector: FormattingCollector): {
  styles: WorkbookRowStyle[]
  isCut: boolean
} {
  const styles: WorkbookRowStyle[] = []
  const rows = [...collector.rows.keys()].sort((first, second) => {
    return first - second
  })

  for (const row of rows) {
    const style = rowStyleOf(collector.rows.get(row) as RowTally)

    if (!style) {
      continue
    }

    const previous = styles.at(-1)
    const isSame = previous
      && previous.to === row - 1
      && previous.bold === style.bold
      && previous.fill === style.fill

    if (isSame) {
      previous.to = row
      continue
    }

    styles.push({ ...style, from: row, to: row })
  }

  return {
    styles: styles.slice(0, FORMATTING_LIMITS.styledRowRunsMax),
    isCut: styles.length > FORMATTING_LIMITS.styledRowRunsMax,
  }
}

function collapseRowHeights(
  collector: FormattingCollector,
  lastRow: number,
): WorkbookRowHeight[] {
  const runs: WorkbookRowHeight[] = []
  const end = Math.min(lastRow, FORMATTING_LIMITS.rowsTracked)

  for (let row = 1; row <= end; row += 1) {
    const height = collector.rowHeights.get(row)

    if (height === undefined) {
      continue
    }

    const previous = runs.at(-1)

    if (previous && previous.to === row - 1 && previous.height === height) {
      previous.to = row
      continue
    }

    runs.push({ from: row, to: row, height })
  }

  return runs.slice(0, FORMATTING_LIMITS.rowHeightRunsMax)
}

/**
 * The formatting summary of one sheet, or undefined when the sheet carries
 * nothing worth repeating (no font, heights, widths or styled rows).
 */
export function summarizeFormatting(
  collector: FormattingCollector,
): WorkbookSheetFormatting | undefined {
  const rowNumbers = [...collector.rows.keys(), ...collector.rowHeights.keys()]
  const lastRow = rowNumbers.length > 0 ? Math.max(...rowNumbers) : 0
  const rowStyles = collapseRowStyles(collector)
  const columnWidths = [...collector.columnWidths.entries()]
    .sort((first, second) => first[0] - second[0])
    .slice(0, FORMATTING_LIMITS.columnWidthsMax)
    .map(([column, width]) => ({ column, width }))
  const formatting: WorkbookSheetFormatting = {
    font: mostCommon(collector.fonts),
    defaultRowHeight: collector.defaultRowHeight,
    rowHeights: collapseRowHeights(collector, lastRow),
    columnWidths,
    rowStyles: rowStyles.styles,
    isRowStylesCut: rowStyles.isCut,
  }
  const isEmpty = !formatting.font
    && formatting.defaultRowHeight === undefined
    && formatting.rowHeights.length === 0
    && formatting.columnWidths.length === 0
    && formatting.rowStyles.length === 0

  return isEmpty ? undefined : formatting
}
