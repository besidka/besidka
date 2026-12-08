import type { RowStyle, Sheet } from '../spec/v1.ts'

export const STYLES_PART = 'xl/styles.xml'
export const DEFAULT_FONT_SIZE = 10

export interface ResolvedRowStyle {
  fontWeight?: 'bold'
  fontStyle?: 'italic'
  backgroundColor?: string
  textColor?: string
  height?: number
}

const NORMAL_CELL_STYLE_XFS = '<cellStyleXfs count="1"><xf numFmtId="0" '
  + 'fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
const NORMAL_CELL_STYLES = '<cellStyles count="1"><cellStyle name="Normal" '
  + 'xfId="0" builtinId="0"/></cellStyles>'

/**
 * Gives the workbook the built-in "Normal" cell style, based on font 0, and
 * points every cell format at it. Without it Google Sheets imports the cells
 * of the default format in Calibri instead of the workbook font (BES-528).
 * A styles part that already has cell styles is left as it is.
 */
export function addNormalCellStyle(stylesXml: string): string {
  if (stylesXml.includes('<cellStyleXfs') || !stylesXml.includes('<cellXfs')) {
    return stylesXml
  }

  const withFormats = stylesXml.replace(/<cellXfs[^>]*>[\s\S]*?<\/cellXfs>/, (
    cellFormats,
  ) => {
    return cellFormats.replace(/<xf(?![^>]*\bxfId=)(?=[\s/>])/g, '<xf xfId="0"')
  })

  return withFormats
    .replace('<cellXfs', `${NORMAL_CELL_STYLE_XFS}<cellXfs`)
    .replace('</cellXfs>', `</cellXfs>${NORMAL_CELL_STYLES}`)
}

function toRowStyle(style: RowStyle): ResolvedRowStyle {
  const resolved: ResolvedRowStyle = {}

  if (style.bold !== undefined) {
    resolved.fontWeight = style.bold ? 'bold' : undefined
  }

  if (style.italic !== undefined) {
    resolved.fontStyle = style.italic ? 'italic' : undefined
  }

  if (style.fill) {
    resolved.backgroundColor = style.fill.toUpperCase()
  }

  if (style.color) {
    resolved.textColor = style.color.toUpperCase()
  }

  if (style.height !== undefined) {
    resolved.height = style.height
  }

  return resolved
}

/**
 * The style of each sheet row number (1 is the header) that a row style
 * names. A later row style wins over an earlier one for the same property;
 * `bold: false` and `italic: false` clear it.
 */
export function resolveRowStyles(
  sheet: Sheet,
): Map<number, ResolvedRowStyle> {
  const styles = new Map<number, ResolvedRowStyle>()

  for (const style of sheet.rowStyles ?? []) {
    const resolved = toRowStyle(style)

    for (const row of style.rows) {
      styles.set(row, { ...styles.get(row), ...resolved })
    }
  }

  return styles
}

export function withoutEmptyStyle(
  style: ResolvedRowStyle,
): ResolvedRowStyle {
  const cleaned: ResolvedRowStyle = {}

  for (const [key, value] of Object.entries(style)) {
    if (value !== undefined) {
      Object.assign(cleaned, { [key]: value })
    }
  }

  return cleaned
}
