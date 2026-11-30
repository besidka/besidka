export const WORKBOOK_VIEW_ROW_LIMIT = 500
export const WORKBOOK_VIEW_COLUMN_LIMIT = 50

export interface WorkbookViewRow {
  row: number
  cells: string[]
}

export interface WorkbookViewSection {
  title: string
  lines: string[]
}

export interface WorkbookViewSheet {
  name: string
  facts: string[]
  columns: string[]
  rows: WorkbookViewRow[]
  totalRows: number
  totalColumns: number
  valuesNote: string | null
  sections: WorkbookViewSection[]
}

export interface WorkbookView {
  notes: string[]
  names: string[]
  sheets: WorkbookViewSheet[]
  isTruncated: boolean
}

const TITLE = '# Workbook map'
const LEGEND_START = 'How to read this map:'
const TRUNCATED_START = '[Truncated:'
const SHEET_HEADING = '## Sheet: '
const NAMES_HEADING = '## Named ranges'
const SECTION_HEADING = '### '
const VALUES_TITLE = 'Values'
const VALUE_ROW = /^\d+(?:,|$)/
const BULLET = '- '

interface RawSheet {
  name: string
  lines: string[]
}

/**
 * Splits one line of the map's Values table into fields. Fields that hold a
 * comma or a quote are wrapped in quotes with inner quotes doubled; a line
 * cut inside a quoted field keeps the rest of it. Returns the fields, never
 * throws.
 */
export function splitWorkbookMapCsvLine(line: string): string[] {
  const fields: string[] = []
  let field = ''
  let isQuoted = false
  let index = 0

  while (index < line.length) {
    const character = line.charAt(index)

    if (isQuoted) {
      if (character === '"' && line.charAt(index + 1) === '"') {
        field += '"'
        index += 2
        continue
      }

      if (character === '"') {
        isQuoted = false
      } else {
        field += character
      }
    } else if (character === '"' && field.length === 0) {
      isQuoted = true
    } else if (character === ',') {
      fields.push(field)
      field = ''
    } else {
      field += character
    }

    index += 1
  }

  fields.push(field)

  return fields
}

function stripBullet(line: string): string {
  return line.startsWith(BULLET) ? line.slice(BULLET.length) : line
}

function groupSections(lines: readonly string[]): {
  facts: string[]
  sections: WorkbookViewSection[]
} {
  const facts: string[] = []
  const sections: WorkbookViewSection[] = []
  let current: WorkbookViewSection | null = null

  for (const line of lines) {
    if (line.startsWith(SECTION_HEADING)) {
      current = { title: line.slice(SECTION_HEADING.length).trim(), lines: [] }
      sections.push(current)
    } else if (current) {
      current.lines.push(line)
    } else {
      facts.push(line)
    }
  }

  return { facts, sections }
}

function parseValues(lines: readonly string[]): {
  columns: string[]
  rows: WorkbookViewRow[]
  valuesNote: string | null
} | null {
  const [header, ...body] = lines

  if (header === undefined) {
    return { columns: [], rows: [], valuesNote: null }
  }

  const headerFields = splitWorkbookMapCsvLine(header)

  if (headerFields[0] !== '#') {
    return null
  }

  const rows: WorkbookViewRow[] = []
  const notes: string[] = []

  for (const line of body) {
    if (VALUE_ROW.test(line)) {
      const [rowNumber = '', ...cells] = splitWorkbookMapCsvLine(line)

      rows.push({ row: Number(rowNumber), cells })
    } else if (line.startsWith('(')) {
      notes.push(line)
    } else {
      return null
    }
  }

  return {
    columns: headerFields.slice(1),
    rows,
    valuesNote: notes.length > 0 ? notes.join(' ') : null,
  }
}

function buildSheet(raw: RawSheet): WorkbookViewSheet | null {
  const { facts, sections } = groupSections(raw.lines)
  const valuesSection = sections.find(({ title }) => title === VALUES_TITLE)
  const values = valuesSection
    ? parseValues(valuesSection.lines)
    : {
      columns: [],
      rows: [],
      valuesNote: null,
    }

  if (!values) {
    return null
  }

  let totalColumns = values.columns.length

  for (const { cells } of values.rows) {
    totalColumns = Math.max(totalColumns, cells.length)
  }

  const columns = values.columns.slice(0, WORKBOOK_VIEW_COLUMN_LIMIT)

  return {
    name: raw.name,
    facts,
    columns,
    rows: values.rows.slice(0, WORKBOOK_VIEW_ROW_LIMIT).map((row) => {
      return { row: row.row, cells: row.cells.slice(0, columns.length) }
    }),
    totalRows: values.rows.length,
    totalColumns,
    valuesNote: values.valuesNote,
    sections: sections
      .filter(({ title }) => title !== VALUES_TITLE)
      .map(({ title, lines }) => ({ title, lines: lines.map(stripBullet) })),
  }
}

/**
 * Reads the model-facing Markdown "workbook map" of a spreadsheet (see
 * `renderWorkbookMap` in `@besidka/doc-renderer/workbook-map`) into a
 * structure a person can read: sheets with their values table, formulas and
 * other sections, without the legend written for the model. Strict on
 * purpose: anything that does not look like the map answers `null`, so the
 * caller can show the plain text instead of a half-read table.
 */
export function parseWorkbookMap(text: string): WorkbookView | null {
  const lines = text.split('\n').map(line => line.replace(/\r$/, ''))

  if (lines[0]?.trim() !== TITLE) {
    return null
  }

  const view: WorkbookView = {
    notes: [],
    names: [],
    sheets: [],
    isTruncated: false,
  }
  const rawSheets: RawSheet[] = []
  let target: 'preamble' | 'names' | 'sheet' = 'preamble'

  for (const line of lines.slice(1)) {
    if (line.trim().length === 0) {
      continue
    }

    if (line.startsWith(TRUNCATED_START)) {
      view.isTruncated = true
    } else if (line.startsWith(SHEET_HEADING)) {
      rawSheets.push({
        name: line.slice(SHEET_HEADING.length).trim(),
        lines: [],
      })
      target = 'sheet'
    } else if (line.trim() === NAMES_HEADING) {
      target = 'names'
    } else if (target === 'sheet') {
      rawSheets[rawSheets.length - 1]?.lines.push(line)
    } else if (target === 'names') {
      view.names.push(stripBullet(line))
    } else if (!line.startsWith(LEGEND_START)) {
      view.notes.push(line)
    }
  }

  for (const rawSheet of rawSheets) {
    const sheet = buildSheet(rawSheet)

    if (!sheet) {
      return null
    }

    view.sheets.push(sheet)
  }

  return view.sheets.length > 0 ? view : null
}
