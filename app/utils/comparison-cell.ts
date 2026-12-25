export type ComparisonCellKind = 'yes' | 'no' | 'unlisted' | 'text'

export interface ComparisonCell {
  kind: ComparisonCellKind
  value: string
  detail: string
}

export interface ComparisonDetail {
  columns: string
  text: string
}

const ANSWER_PATTERN = /^(yes|no)(?:,\s*(.+))?$/i
const UNLISTED_PATTERN = /^not listed/i

/**
 * Reads one value of `comparison.rows` in `content/index.md`. "yes" and "no"
 * become a mark, and the words after "Yes," or "No," become a detail that the
 * table shows under the row name. "Not listed by ..." becomes a dash. Any
 * other value is shown in the cell as written.
 */
export function parseComparisonCell(value: string): ComparisonCell {
  const answer = ANSWER_PATTERN.exec(value)

  if (answer) {
    const detail = answer[2] ?? ''

    return {
      kind: answer[1]!.toLowerCase() as 'yes' | 'no',
      value,
      detail: detail.charAt(0).toUpperCase() + detail.slice(1),
    }
  }

  if (UNLISTED_PATTERN.test(value)) {
    return { kind: 'unlisted', value, detail: '' }
  }

  return { kind: 'text', value, detail: '' }
}

/**
 * Columns with the same detail share one entry, so "ChatGPT, Gemini: ..." is
 * said once.
 */
export function getComparisonDetails(
  columns: string[],
  cells: ComparisonCell[],
): ComparisonDetail[] {
  const columnsByDetail = new Map<string, string[]>()

  cells.forEach((cell, cellIndex) => {
    if (!cell.detail) {
      return
    }

    const sharedColumns = columnsByDetail.get(cell.detail) ?? []

    sharedColumns.push(columns[cellIndex] ?? '')
    columnsByDetail.set(cell.detail, sharedColumns)
  })

  return [...columnsByDetail].map(([text, sharedColumns]) => {
    return { columns: sharedColumns.join(', '), text }
  })
}
