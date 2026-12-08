import { parseXml } from '../validate/xml.ts'
import type { XmlEvent } from '../validate/xml.ts'
import type { ZipEntry } from '../validate/zip.ts'
import {
  ExtractError,
  TextSink,
  WindowedPart,
  ATTRIBUTES_MAX,
  addTruncation,
  cutToCharacters,
  findEntry,
  meterEvents,
  readRelationships,
  relationshipIdOf,
  scanPart,
} from './common.ts'
import type { ExtractionOutput, OfficePackage } from './common.ts'
import { BUILT_IN_FORMAT_CODES } from './xlsx-structure.ts'
import {
  readFormattingStart,
  readRowHeight,
  recordCellStyle,
} from './xlsx-formatting.ts'
import type { FormattingCollector, StyleFact } from './xlsx-formatting.ts'
import { cellAddress, parseRange, rangeAddress } from '../workbook-map/address.ts'
import {
  FORMULA_CHARACTERS_MAX,
  canExpandShared,
  tokenizeFormula,
} from '../workbook-map/formula.ts'
import type {
  SheetVisibility,
  WorkbookDataTableInputs,
  WorkbookFormulaKind,
} from '../workbook-map/types.ts'

interface SheetReference {
  name: string
  partName: string
  visibility: SheetVisibility
}

interface DefinedName {
  name: string
  refersTo: string
  localSheetId: number | null
}

interface Workbook {
  sheets: SheetReference[]
  date1904: boolean
  sharedStringsPart: string
  stylesPart: string
  declaredSheetNames: string[]
  names: DefinedName[]
  hiddenNamesSkipped: number
  namesNotRead: number
}

export interface CellFormats {
  serialFormats: Map<number, SerialFormat>
  formatCodes: Map<number, string>
  styleFacts: Map<number, StyleFact>
}

type SerialFormat
  = | 'date'
    | 'time'
    | 'elapsedHours'
    | 'elapsedMinutes'
    | 'elapsedSeconds'

export interface RawCell {
  column: number
  text: string
  sharedIndex: number
  formula?: string
  formulaKind?: Exclude<WorkbookFormulaKind, 'normal'>
  arrayRange?: string
  sharedFrom?: string
  dataTable?: WorkbookDataTableInputs
  numberFormat?: string
}

export interface SheetCollector {
  formatCodes: Map<number, string>
  formulaCharacters: { used: number, max: number }
  usedRange?: string
  frozenRows: number
  frozenColumns: number
  isFormulaLimit: boolean
  formatting?: FormattingCollector
}

interface SheetRow {
  number: number
  cells: RawCell[]
}

export interface SheetData {
  rows: SheetRow[]
  cellCount: number
  sharedIndexes: Set<number>
  hasMoreRows: boolean
  hasDroppedColumns: boolean
  hasTruncatedCells: boolean
  hasCellLimit: boolean
}

const SHARED_STRING_RECORD = 'si'
const WORKBOOK_PART = 'xl/workbook.xml'
const DEFAULT_SHARED_STRINGS_PART = 'xl/sharedStrings.xml'
const DEFAULT_STYLES_PART = 'xl/styles.xml'
const WORKSHEET_TYPE_SUFFIX = '/worksheet'
const SHARED_STRINGS_TYPE_SUFFIX = '/sharedStrings'
const STYLES_TYPE_SUFFIX = '/styles'
const MAX_COLUMN_LETTERS = 3
const FIRST_UPPERCASE_CODE = 65
const LAST_UPPERCASE_CODE = 90
const BUILT_IN_DATE_FORMATS: ReadonlySet<number> = new Set([
  14, 15, 16, 17, 22,
  27, 28, 29, 30, 31, 36,
  50, 51, 52, 53, 54, 55, 56, 57, 58,
])
const BUILT_IN_TIME_FORMATS: ReadonlySet<number> = new Set([
  18, 19, 20, 21, 32, 33, 34, 35, 45, 47,
])
const BUILT_IN_ELAPSED_HOURS_FORMAT = 46
const FORMAT_CODE_MAX_CHARACTERS = 255
const FORMATS_MAX = 1024
const SHEET_NAME_MAX = 255
const NAME_TEXT_MAX = 2000
const NAMES_MAX = 500
const BUILT_IN_NAME_PREFIX = '_xlnm.'
const FROZEN_MAX = 100_000
const SHARED_MAX = 100_000
export const FORMULA_CELL_OVERHEAD_CHARACTERS = 100
const SKIPPED_NAMES_MAX = 10
const SKIPPED_NAME_CHARACTERS_MAX = 64
const STYLES_MAX = 65_536
const STORED_CHARACTERS_MAX = 8 * 1024 * 1024
const ROW_GAP_MAX = 20
const MILLISECONDS_PER_DAY = 86_400_000
const SECONDS_PER_DAY = 86_400
const DATE_1904_OFFSET_DAYS = 1462
const LAST_SERIAL = 2_958_465
const MAX_ELAPSED_SERIAL = 1e9
const LEAP_BUG_SERIAL = 60
const EXCEL_EPOCH_AFTER_LEAP_BUG = Date.UTC(1899, 11, 30)
const EXCEL_EPOCH_BEFORE_LEAP_BUG = Date.UTC(1899, 11, 31)

function columnIndexOf(reference: string | undefined): number | null {
  if (reference === undefined) {
    return null
  }

  let index = 0
  let letters = 0

  for (const character of reference) {
    const code = character.charCodeAt(0)

    if (code < FIRST_UPPERCASE_CODE || code > LAST_UPPERCASE_CODE) {
      break
    }

    letters += 1

    if (letters > MAX_COLUMN_LETTERS) {
      return Number.MAX_SAFE_INTEGER
    }

    index = index * 26 + (code - FIRST_UPPERCASE_CODE + 1)
  }

  return letters === 0 ? null : index - 1
}

function escapeCsvField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function elapsedFormatOf(unit: string): SerialFormat | null {
  const letter = unit.charAt(0).toLowerCase()

  if (!/^(?:h+|m+|s+)$/i.test(unit)) {
    return null
  }

  if (letter === 'h') {
    return 'elapsedHours'
  }

  return letter === 'm' ? 'elapsedMinutes' : 'elapsedSeconds'
}

function classifyFormatCode(formatCode: string): SerialFormat | null {
  const code = formatCode.slice(0, FORMAT_CODE_MAX_CHARACTERS)
  let hasYearOrDay = false
  let hasHourOrSecond = false
  let hasMonthOrMinute = false
  let elapsed: SerialFormat | null = null
  let index = 0

  while (index < code.length) {
    const character = code.charAt(index)

    if (character === '"') {
      const close = code.indexOf('"', index + 1)

      index = close === -1 ? code.length : close + 1
    } else if (character === '\\' || character === '_' || character === '*') {
      index += 2
    } else if (character === '[') {
      const close = code.indexOf(']', index + 1)

      if (close === -1) {
        index += 1
        continue
      }

      elapsed = elapsed ?? elapsedFormatOf(code.slice(index + 1, close))
      index = close + 1
    } else {
      const lower = character.toLowerCase()

      hasYearOrDay = hasYearOrDay || lower === 'y' || lower === 'd'
      hasHourOrSecond = hasHourOrSecond || lower === 'h' || lower === 's'
      hasMonthOrMinute = hasMonthOrMinute || lower === 'm'
      index += 1
    }
  }

  if (elapsed !== null) {
    return elapsed
  }

  if (hasYearOrDay || (hasMonthOrMinute && !hasHourOrSecond)) {
    return 'date'
  }

  return hasHourOrSecond ? 'time' : null
}

function builtInFormatOf(formatId: number): SerialFormat | null {
  if (formatId === BUILT_IN_ELAPSED_HOURS_FORMAT) {
    return 'elapsedHours'
  }

  if (BUILT_IN_TIME_FORMATS.has(formatId)) {
    return 'time'
  }

  return BUILT_IN_DATE_FORMATS.has(formatId) ? 'date' : null
}

function pad(part: number): string {
  return String(part).padStart(2, '0')
}

function formatElapsed(serial: number, format: SerialFormat): string | null {
  if (serial < 0 || serial > MAX_ELAPSED_SERIAL) {
    return null
  }

  const totalSeconds = Math.round(serial * SECONDS_PER_DAY)

  if (format === 'elapsedSeconds') {
    return String(totalSeconds)
  }

  const seconds = totalSeconds % 60

  if (format === 'elapsedMinutes') {
    return `${Math.floor(totalSeconds / 60)}:${pad(seconds)}`
  }

  const minutes = Math.floor((totalSeconds % 3600) / 60)

  return `${Math.floor(totalSeconds / 3600)}:${pad(minutes)}:${pad(seconds)}`
}

function formatSerial(
  raw: string,
  date1904: boolean,
  format: SerialFormat,
): string | null {
  const serial = Number(raw)

  if (raw === '' || !Number.isFinite(serial)) {
    return null
  }

  if (format !== 'date' && format !== 'time') {
    return formatElapsed(serial, format)
  }

  if (serial <= 0 || serial > LAST_SERIAL) {
    return null
  }

  const shifted = date1904 && serial >= 1
    ? serial + DATE_1904_OFFSET_DAYS
    : serial
  let wholeDays = Math.floor(shifted)
  let seconds = Math.round((shifted - wholeDays) * SECONDS_PER_DAY)

  if (seconds >= SECONDS_PER_DAY) {
    wholeDays += 1
    seconds -= SECONDS_PER_DAY
  }

  const time = [
    Math.floor(seconds / 3600),
    Math.floor((seconds % 3600) / 60),
    seconds % 60,
  ].map(pad).join(':')

  if (wholeDays === 0 || format === 'time') {
    return time
  }

  let date: string

  if (wholeDays === LEAP_BUG_SERIAL) {
    date = '1900-02-29'
  } else {
    const epoch = wholeDays < LEAP_BUG_SERIAL
      ? EXCEL_EPOCH_BEFORE_LEAP_BUG
      : EXCEL_EPOCH_AFTER_LEAP_BUG

    date = new Date(epoch + wholeDays * MILLISECONDS_PER_DAY)
      .toISOString()
      .slice(0, 10)
  }

  return seconds === 0 ? date : `${date}T${time}`
}

function visibilityOf(state: string | undefined): SheetVisibility {
  if (state === 'hidden') {
    return 'hidden'
  }

  return state === 'veryHidden' ? 'very-hidden' : 'visible'
}

export function readWorkbook(officePackage: OfficePackage): Workbook {
  const workbookPart = officePackage.mainPart || WORKBOOK_PART
  const entry = findEntry(officePackage, workbookPart)

  if (!entry) {
    throw new ExtractError(
      'ooxml_main_part_missing',
      'The workbook has no xl/workbook.xml part',
    )
  }

  const declared: Array<{
    name: string
    relationshipId: string | null
    visibility: SheetVisibility
  }> = []
  const names: DefinedName[] = []
  let date1904 = false
  let hiddenNamesSkipped = 0
  let namesNotRead = 0

  scanPart(officePackage, entry, (events) => {
    declared.length = 0
    names.length = 0
    date1904 = false
    hiddenNamesSkipped = 0
    namesNotRead = 0

    let pendingName: DefinedName | null = null

    for (const event of events) {
      if (event.type === 'text') {
        if (pendingName && pendingName.refersTo.length < NAME_TEXT_MAX) {
          pendingName.refersTo += event.text
        }

        continue
      }

      if (event.type === 'end') {
        if (event.name === 'definedName' && pendingName) {
          names.push(pendingName)
          pendingName = null
        }

        continue
      }

      if (event.name === 'sheet') {
        declared.push({
          name: (event.attributes.name ?? '').slice(0, SHEET_NAME_MAX),
          relationshipId: relationshipIdOf(event.attributes),
          visibility: visibilityOf(event.attributes.state),
        })
      } else if (event.name === 'workbookPr') {
        const flag = event.attributes.date1904

        date1904 = flag === '1' || flag === 'true'
      } else if (event.name === 'definedName') {
        const name = (event.attributes.name ?? '').slice(0, NAME_TEXT_MAX)
        const isHidden = event.attributes.hidden === '1'
          || event.attributes.hidden === 'true'
          || name.startsWith(BUILT_IN_NAME_PREFIX)

        if (isHidden) {
          hiddenNamesSkipped += 1
          continue
        }

        if (names.length >= NAMES_MAX) {
          namesNotRead += 1
          continue
        }

        const sheetIndex = Number.parseInt(
          event.attributes.localSheetId ?? '',
          10,
        )

        pendingName = {
          name,
          refersTo: '',
          localSheetId: Number.isInteger(sheetIndex) ? sheetIndex : null,
        }
      }
    }

    return false
  }, { keepAttributePrefixes: true })

  const relationships = readRelationships(officePackage, workbookPart)
  const byId = new Map(relationships.map((relationship) => {
    return [relationship.id, relationship] as const
  }))
  const sheets: SheetReference[] = []
  const seenParts = new Set<string>()

  for (const sheet of declared) {
    const relationship = sheet.relationshipId === null
      ? undefined
      : byId.get(sheet.relationshipId)

    if (!relationship?.type.endsWith(WORKSHEET_TYPE_SUFFIX)) {
      continue
    }

    const partKey = relationship.target.toLowerCase()

    if (!seenParts.has(partKey)) {
      seenParts.add(partKey)
      sheets.push({
        name: sheet.name,
        partName: relationship.target,
        visibility: sheet.visibility,
      })
    }
  }

  const sharedStrings = relationships.find((relationship) => {
    return relationship.type.endsWith(SHARED_STRINGS_TYPE_SUFFIX)
  })
  const styles = relationships.find((relationship) => {
    return relationship.type.endsWith(STYLES_TYPE_SUFFIX)
  })

  return {
    sheets,
    date1904,
    sharedStringsPart: sharedStrings?.target ?? DEFAULT_SHARED_STRINGS_PART,
    stylesPart: styles?.target ?? DEFAULT_STYLES_PART,
    declaredSheetNames: declared.map(sheet => sheet.name),
    names,
    hiddenNamesSkipped,
    namesNotRead,
  }
}

const STYLE_TABLE_MAX = 4096
const RGB_PATTERN = /^(?:[0-9A-Fa-f]{2})?([0-9A-Fa-f]{6})$/

interface FontFact {
  bold: boolean
  font?: string
}

function isOn(value: string | undefined): boolean {
  return value === undefined || (value !== '0' && value !== 'false')
}

/**
 * Reads the `fonts` and `fills` tables of the styles part so a cell format
 * can be told apart by its bold font, font name and size, and solid fill.
 * Theme and indexed colors are not resolved: only an explicit RGB fill
 * counts.
 */
class StyleTableReader {
  private readonly fonts: FontFact[] = []
  private readonly fills: (string | undefined)[] = []
  private section: 'fonts' | 'fills' | null = null
  private font: { name?: string, size?: string, bold: boolean } | null = null
  private fill: { solid: boolean, color?: string } | null = null

  read(event: XmlEvent): void {
    if (event.type === 'start') {
      this.readStart(event.name, event.attributes)
    } else if (event.type === 'end') {
      this.readEnd(event.name)
    }
  }

  factOf(attributes: Record<string, string>): StyleFact {
    const font = this.fonts[Number(attributes.fontId ?? 0)]
    const fill = this.fills[Number(attributes.fillId ?? 0)]

    return {
      bold: font?.bold ?? false,
      ...(font?.font ? { font: font.font } : {}),
      ...(fill ? { fill } : {}),
    }
  }

  private readStart(name: string, attributes: Record<string, string>): void {
    if (name === 'fonts' || name === 'fills') {
      this.section = name
    } else if (this.section === 'fonts') {
      if (name === 'font') {
        this.font = { bold: false }
      } else if (this.font && name === 'name') {
        this.font.name = attributes.val
      } else if (this.font && name === 'sz') {
        this.font.size = attributes.val
      } else if (this.font && name === 'b') {
        this.font.bold = isOn(attributes.val)
      }
    } else if (this.section === 'fills') {
      if (name === 'fill') {
        this.fill = { solid: false }
      } else if (this.fill && name === 'patternFill') {
        this.fill.solid = attributes.patternType === 'solid'
      } else if (this.fill && name === 'fgColor') {
        const match = RGB_PATTERN.exec(attributes.rgb ?? '')

        this.fill.color = match ? `#${match[1]?.toUpperCase()}` : undefined
      }
    }
  }

  private readEnd(name: string): void {
    if (name === 'fonts' || name === 'fills') {
      this.section = null
    } else if (name === 'font' && this.font) {
      if (this.fonts.length < STYLE_TABLE_MAX) {
        const label = [this.font.name, this.font.size]
          .filter(Boolean)
          .join(' ')
          .slice(0, 60)

        this.fonts.push({
          bold: this.font.bold,
          ...(label ? { font: label } : {}),
        })
      }

      this.font = null
    } else if (name === 'fill' && this.fill) {
      if (this.fills.length < STYLE_TABLE_MAX) {
        this.fills.push(this.fill.solid ? this.fill.color : undefined)
      }

      this.fill = null
    }
  }
}

export function readCellFormats(
  officePackage: OfficePackage,
  partName: string,
): CellFormats {
  const serialFormats = new Map<number, SerialFormat>()
  const formatCodes = new Map<number, string>()
  const styleFacts = new Map<number, StyleFact>()
  const entry = findEntry(officePackage, partName)

  if (!entry) {
    return { serialFormats, formatCodes, styleFacts }
  }

  scanPart(officePackage, entry, (events) => {
    serialFormats.clear()
    formatCodes.clear()
    styleFacts.clear()

    const fonts = new StyleTableReader()

    const customFormats = new Map<number, SerialFormat | null>()
    const customCodes = new Map<number, string>()
    let isInCellFormats = false
    let styleIndex = 0

    for (const event of events) {
      fonts.read(event)

      if (event.type === 'start') {
        if (event.name === 'numFmt' && customFormats.size < FORMATS_MAX) {
          const code = event.attributes.formatCode ?? ''

          customFormats.set(
            Number(event.attributes.numFmtId),
            classifyFormatCode(code),
          )
          customCodes.set(
            Number(event.attributes.numFmtId),
            code.slice(0, FORMAT_CODE_MAX_CHARACTERS),
          )
        } else if (event.name === 'cellXfs') {
          isInCellFormats = true
        } else if (event.name === 'xf' && isInCellFormats) {
          const formatId = Number(event.attributes.numFmtId ?? 0)
          const format = customFormats.has(formatId)
            ? customFormats.get(formatId)
            : builtInFormatOf(formatId)
          const code = customCodes.get(formatId)
            ?? BUILT_IN_FORMAT_CODES.get(formatId)
            ?? (formatId > 0 ? `built-in format ${formatId}` : null)

          if (format) {
            serialFormats.set(styleIndex, format)
          }

          if (code) {
            formatCodes.set(styleIndex, code)
          }

          styleFacts.set(styleIndex, fonts.factOf(event.attributes))
          styleIndex += 1

          if (styleIndex >= STYLES_MAX) {
            return true
          }
        }
      } else if (event.type === 'end' && event.name === 'cellXfs') {
        return true
      }
    }

    return false
  })

  return { serialFormats, formatCodes, styleFacts }
}

export class SharedStrings {
  private readonly strings: string[] = []
  private readonly needed = new Set<number>()
  private readonly cutStrings = new Set<number>()
  private readonly officePackage: OfficePackage
  private readonly part: WindowedPart | null
  private events: Iterator<XmlEvent> | null = null
  private knownRecordCount: number | null = null
  private highestNeeded = -1
  private storedCharacters = 0
  private position = 0
  private isInRecord = false
  private isWanted = false
  private isInText = false
  private phoneticDepth = 0
  private value = ''

  constructor(officePackage: OfficePackage, entry: ZipEntry | null) {
    this.officePackage = officePackage
    this.part = entry === null
      ? null
      : new WindowedPart(officePackage, entry, SHARED_STRING_RECORD)
  }

  resolve(index: number): string {
    return this.strings[index] ?? ''
  }

  /**
   * Makes the strings at `indexes` available. The part is read forward only
   * as far as the highest index asked for. Every record passed on the way is
   * kept, up to a character budget, so a later sheet that shares strings with
   * an earlier one finds them; the part is read again from the start only
   * when a record was passed after that budget was spent.
   */
  ensure(indexes: Iterable<number>): void {
    if (this.part === null) {
      return
    }

    let hasNew = false
    let isBehind = false

    for (const index of indexes) {
      if (this.cutStrings.has(index)) {
        addTruncation(this.officePackage.stats, 'cell_chars_limit')
      }

      const isBeyondTable = this.knownRecordCount !== null
        && index >= this.knownRecordCount

      if (
        isBeyondTable
        || this.strings[index] !== undefined
        || this.needed.has(index)
      ) {
        continue
      }

      this.needed.add(index)
      this.highestNeeded = Math.max(this.highestNeeded, index)
      hasNew = true
      isBehind = isBehind || index < this.position
    }

    if (!hasNew) {
      return
    }

    if (isBehind) {
      this.part.rewind()
      this.events = null
      this.position = 0
      this.isInRecord = false
    }

    this.advance(this.part)
  }

  private advance(part: WindowedPart): void {
    while (this.position <= this.highestNeeded) {
      if (this.events === null) {
        const text = part.next()

        if (text === null) {
          this.knownRecordCount = this.position

          if (part.isCut) {
            addTruncation(this.officePackage.stats, 'part_limit')
          }

          return
        }

        this.events = meterEvents(
          this.officePackage,
          parseXml(text, { attributesMax: ATTRIBUTES_MAX }),
        )[Symbol.iterator]()
      }

      const step = this.events.next()

      if (step.done) {
        this.events = null
        continue
      }

      this.consume(step.value)
    }
  }

  private consume(event: XmlEvent): void {
    if (event.type === 'start') {
      if (event.name === 'si') {
        this.isInRecord = true
        this.isWanted = this.needed.has(this.position)
          || this.storedCharacters < STORED_CHARACTERS_MAX
        this.isInText = false
        this.phoneticDepth = 0
        this.value = ''
      } else if (this.isInRecord && event.name === 'rPh') {
        this.phoneticDepth += 1
      } else if (this.isInRecord && event.name === 't') {
        this.isInText = this.phoneticDepth === 0
      }

      return
    }

    if (event.type === 'text') {
      const { cellCharsMax } = this.officePackage.limits

      if (this.isInText && this.isWanted && this.value.length <= cellCharsMax) {
        this.value += event.text
      }

      return
    }

    if (event.name === 't') {
      this.isInText = false
    } else if (event.name === 'rPh') {
      this.phoneticDepth -= 1
    } else if (event.name === 'si') {
      this.finishRecord()
    }
  }

  private finishRecord(): void {
    const { cellCharsMax } = this.officePackage.limits

    if (this.isWanted) {
      if (this.value.length > cellCharsMax) {
        this.cutStrings.add(this.position)

        if (this.needed.has(this.position)) {
          addTruncation(this.officePackage.stats, 'cell_chars_limit')
        }
      }

      const kept = cutToCharacters(this.value, cellCharsMax)

      this.strings[this.position] = kept
      this.storedCharacters += kept.length
    }

    this.position += 1
    this.isInRecord = false
    this.isWanted = false
    this.value = ''
  }
}

function readSheetView(
  name: string,
  attributes: Record<string, string>,
  collector: SheetCollector,
  viewState: { views: number },
): void {
  if (name === 'dimension') {
    const range = parseRange(attributes.ref ?? '')

    collector.usedRange = range ? rangeAddress(range) : undefined
  } else if (name === 'sheetView') {
    viewState.views += 1
  } else if (name === 'pane' && viewState.views === 1) {
    const isFrozen = attributes.state === 'frozen'
      || attributes.state === 'frozenSplit'

    if (!isFrozen) {
      return
    }

    const rows = Math.floor(Number(attributes.ySplit ?? 0))
    const columns = Math.floor(Number(attributes.xSplit ?? 0))

    collector.frozenRows = Number.isFinite(rows)
      ? Math.min(Math.max(rows, 0), FROZEN_MAX)
      : 0
    collector.frozenColumns = Number.isFinite(columns)
      ? Math.min(Math.max(columns, 0), FROZEN_MAX)
      : 0
  }
}

function inputCell(reference: string | undefined): string | undefined {
  const range = parseRange(reference ?? '')

  return range ? rangeAddress(range) : undefined
}

function dataTableInputs(
  attributes: Record<string, string>,
): WorkbookDataTableInputs {
  const first = inputCell(attributes.r1)

  if (attributes.dt2D === '1' || attributes.dt2D === 'true') {
    return { rowInput: first, columnInput: inputCell(attributes.r2) }
  }

  return attributes.dtr === '1' || attributes.dtr === 'true'
    ? { rowInput: first }
    : { columnInput: first }
}

interface SharedMaster {
  address: string
  isExpandable: boolean
}

/**
 * Turns the `<f>` element of a cell into the formula fields of the cell. A
 * shared formula's master keeps its text; a follower is marked `shared` with
 * the master's address and gets no text of its own, so a group of any size
 * costs one formula. A master the tokenizer cannot shift safely leaves its
 * followers marked as copies. A master is registered only once its text
 * fits the formula budget. Created once per pass over the part.
 */
class FormulaReader {
  private readonly masters = new Map<string, SharedMaster>()

  private readonly collector: SheetCollector

  constructor(collector: SheetCollector) {
    this.collector = collector
  }

  attach(
    cell: RawCell | null,
    position: { row: number, column: number },
    attributes: Record<string, string>,
    text: string,
  ): RawCell | null {
    const fields = this.fieldsOf(attributes, text)

    if (fields === null) {
      return cell
    }

    const budget = this.collector.formulaCharacters
    const cost = (fields.formula ?? '').length + FORMULA_CELL_OVERHEAD_CHARACTERS

    if (budget.used + cost > budget.max) {
      this.collector.isFormulaLimit = true

      return cell
    }

    budget.used += cost

    if (attributes.t === 'shared' && text.length > 0) {
      this.register(attributes, position, text)
    }

    const target = cell ?? { column: position.column, text: '', sharedIndex: -1 }

    return Object.assign(target, fields)
  }

  private register(
    attributes: Record<string, string>,
    position: { row: number, column: number },
    text: string,
  ): void {
    const id = attributes.si ?? ''

    if (attributes.ref === undefined) {
      return
    }

    if (!this.masters.has(id) && this.masters.size >= SHARED_MAX) {
      return
    }

    this.masters.set(id, {
      address: cellAddress(position.row, position.column + 1),
      isExpandable: canExpandShared(tokenizeFormula(text)),
    })
  }

  private fieldsOf(
    attributes: Record<string, string>,
    text: string,
  ): Partial<RawCell> | null {
    const kind = attributes.t ?? 'normal'

    if (kind === 'array') {
      return {
        formula: text,
        formulaKind: 'array',
        arrayRange: inputCell(attributes.ref),
      }
    }

    if (kind === 'dataTable') {
      return {
        formulaKind: 'data-table',
        arrayRange: inputCell(attributes.ref),
        dataTable: dataTableInputs(attributes),
      }
    }

    if (kind !== 'shared' || text.length > 0) {
      return text.length > 0 ? { formula: text } : null
    }

    const master = this.masters.get(attributes.si ?? '')

    if (!master) {
      return { formulaKind: 'shared-copy', sharedFrom: 'an unknown cell' }
    }

    return {
      formulaKind: master.isExpandable ? 'shared' : 'shared-copy',
      sharedFrom: master.address,
    }
  }
}

export function readSheet(
  officePackage: OfficePackage,
  entry: ZipEntry,
  serialFormats: Map<number, SerialFormat>,
  date1904: boolean,
  cellsAvailable: number,
  collector: SheetCollector | null = null,
): { data: SheetData, isCut: boolean } {
  const { rowsMax, columnsMax, cellCharsMax } = officePackage.limits
  const formulaBase = collector?.formulaCharacters.used ?? 0
  let data = createSheetData()

  const outcome = scanPart(officePackage, entry, (events) => {
    data = createSheetData()

    if (collector) {
      collector.formulaCharacters.used = formulaBase
      collector.isFormulaLimit = false
    }

    const formulas = collector ? new FormulaReader(collector) : null
    const viewState = { views: 0 }
    let isInFormula = false
    let formulaText = ''
    let formulaAttributes: Record<string, string> | null = null
    let isInSheetData = false
    let rowCells: RawCell[] = []
    let rowNumber = 0
    let lastRowNumber = 0
    let nextColumn = 0
    let column: number | null = null
    let type = 'n'
    let styleIndex = 0
    let valueText = ''
    let inlineText = ''
    let isInValue = false
    let isInInline = false
    let isInInlineText = false
    let phoneticDepth = 0

    for (const event of events) {
      if (event.type === 'start') {
        if (event.name === 'sheetData') {
          isInSheetData = true
        } else if (!isInSheetData) {
          if (collector) {
            readSheetView(event.name, event.attributes, collector, viewState)
          }

          if (collector?.formatting) {
            readFormattingStart(
              event.name,
              event.attributes,
              collector.formatting,
            )
          }

          continue
        } else if (event.name === 'row') {
          const declared = Number.parseInt(event.attributes.r ?? '', 10)

          rowNumber = Number.isInteger(declared) && declared > lastRowNumber
            ? declared
            : lastRowNumber + 1
          rowCells = []
          nextColumn = 0

          if (collector?.formatting) {
            readRowHeight(rowNumber, event.attributes, collector.formatting)
          }
        } else if (event.name === 'c') {
          column = columnIndexOf(event.attributes.r) ?? nextColumn
          type = event.attributes.t ?? 'n'
          styleIndex = Number(event.attributes.s ?? 0)
          valueText = ''
          inlineText = ''
          formulaText = ''
          formulaAttributes = null
          nextColumn = column + 1
        } else if (event.name === 'v') {
          isInValue = true
        } else if (event.name === 'f' && formulas) {
          isInFormula = true
          formulaAttributes = event.attributes
        } else if (event.name === 'is') {
          isInInline = true
        } else if (event.name === 'rPh') {
          phoneticDepth += 1
        } else if (event.name === 't') {
          isInInlineText = isInInline && phoneticDepth === 0
        }
      } else if (event.type === 'text') {
        if (isInValue) {
          valueText += event.text
        } else if (isInInlineText) {
          inlineText += event.text
        } else if (
          isInFormula
          && formulaText.length <= FORMULA_CHARACTERS_MAX
        ) {
          formulaText += event.text
        }
      } else if (event.name === 'v') {
        isInValue = false
      } else if (event.name === 'f') {
        isInFormula = false
      } else if (event.name === 't') {
        isInInlineText = false
      } else if (event.name === 'rPh') {
        phoneticDepth -= 1
      } else if (event.name === 'is') {
        isInInline = false
      } else if (event.name === 'c' && column !== null) {
        let cell = buildCell(
          column,
          type,
          styleIndex,
          valueText,
          inlineText,
          serialFormats,
          date1904,
        )

        if (collector?.formatting) {
          recordCellStyle(
            rowNumber,
            styleIndex,
            cell !== null,
            collector.formatting,
          )
        }

        if (formulas && collector) {
          if (formulaAttributes) {
            cell = formulas.attach(
              cell,
              { row: rowNumber, column },
              formulaAttributes,
              formulaText,
            )
          }

          const formatCode = collector.formatCodes.get(styleIndex)

          if (cell && formatCode) {
            cell.numberFormat = formatCode
          }
        }

        column = null

        if (cell === null) {
          continue
        }

        if (cell.column >= columnsMax) {
          data.hasDroppedColumns = true
          continue
        }

        if (data.cellCount >= cellsAvailable) {
          data.hasCellLimit = true

          if (rowCells.length > 0 && data.rows.length < rowsMax) {
            data.rows.push({ number: rowNumber, cells: rowCells })
          }

          return true
        }

        if (cell.text.length > cellCharsMax) {
          data.hasTruncatedCells = true
          cell.text = cutToCharacters(cell.text, cellCharsMax)
        }

        data.cellCount += 1

        if (cell.sharedIndex >= 0) {
          data.sharedIndexes.add(cell.sharedIndex)
        }

        rowCells.push(cell)
      } else if (event.name === 'row') {
        lastRowNumber = rowNumber

        if (rowCells.length === 0) {
          continue
        }

        if (data.rows.length >= rowsMax) {
          data.hasMoreRows = true

          return true
        }

        data.rows.push({ number: rowNumber, cells: rowCells })
        rowCells = []
      } else if (event.name === 'sheetData') {
        return true
      }
    }

    return false
  })

  return { data, isCut: outcome.cut }
}

function createSheetData(): SheetData {
  return {
    rows: [],
    cellCount: 0,
    sharedIndexes: new Set(),
    hasMoreRows: false,
    hasDroppedColumns: false,
    hasTruncatedCells: false,
    hasCellLimit: false,
  }
}

function buildCell(
  column: number,
  type: string,
  styleIndex: number,
  valueText: string,
  inlineText: string,
  serialFormats: Map<number, SerialFormat>,
  date1904: boolean,
): RawCell | null {
  if (type === 's') {
    const sharedIndex = Number.parseInt(valueText, 10)

    return Number.isInteger(sharedIndex) && sharedIndex >= 0
      ? { column, text: '', sharedIndex }
      : null
  }

  let text: string

  if (type === 'inlineStr') {
    text = inlineText
  } else if (type === 'b') {
    text = valueText.trim() === '1' ? 'TRUE' : 'FALSE'
  } else if (type === 'n' && serialFormats.has(styleIndex)) {
    text = formatSerial(
      valueText.trim(),
      date1904,
      serialFormats.get(styleIndex) as SerialFormat,
    ) ?? valueText.trim()
  } else {
    text = valueText.trim()
  }

  return text.length === 0 ? null : { column, text, sharedIndex: -1 }
}

function renderRow(row: RawCell[], shared: SharedStrings): string | null {
  const fields: string[] = []
  let hasText = false

  for (const cell of row) {
    const text = cell.sharedIndex >= 0
      ? shared.resolve(cell.sharedIndex)
      : cell.text

    if (cell.column < fields.length) {
      continue
    }

    while (fields.length < cell.column) {
      fields.push('')
    }

    hasText = hasText || text.length > 0
    fields.push(escapeCsvField(text))
  }

  return hasText ? fields.join(',') : null
}

function skippedSheetsNotice(skipped: SheetReference[]): string {
  const names = skipped
    .slice(0, SKIPPED_NAMES_MAX)
    .map(sheet => sheet.name.slice(0, SKIPPED_NAME_CHARACTERS_MAX))
  const rest = skipped.length - names.length
  const list = rest > 0 ? `${names.join(', ')}, and ${rest} more` : names.join(', ')

  return `[Truncated: ${skipped.length} more sheets not included because `
    + `the cell limit was reached: ${list}.]`
}

export function extractXlsx(officePackage: OfficePackage): ExtractionOutput {
  const { limits, stats } = officePackage
  const workbook = readWorkbook(officePackage)
  const { serialFormats } = readCellFormats(
    officePackage,
    workbook.stylesPart,
  )
  const shared = new SharedStrings(
    officePackage,
    findEntry(officePackage, workbook.sharedStringsPart),
  )
  const sink = new TextSink(limits.textBytesMax)
  const sheetsIncluded = Math.min(workbook.sheets.length, limits.sheetsMax)
  let cellsUsed = 0
  let sheetsWritten = 0
  let hasContent = false

  stats.sheetsTotal = workbook.sheets.length

  if (workbook.sheets.length > limits.sheetsMax) {
    addTruncation(stats, 'sheets_limit')
  }

  const includedSheets = workbook.sheets.slice(0, sheetsIncluded)

  for (const [sheetIndex, sheet] of includedSheets.entries()) {
    if (cellsUsed >= limits.cellsMax) {
      addTruncation(stats, 'cells_limit')
      sink.add(skippedSheetsNotice(includedSheets.slice(sheetIndex)))
      break
    }

    const entry = findEntry(officePackage, sheet.partName)

    if (!entry) {
      continue
    }

    const { data, isCut } = readSheet(
      officePackage,
      entry,
      serialFormats,
      workbook.date1904,
      limits.cellsMax - cellsUsed,
    )

    cellsUsed += data.cellCount
    shared.ensure(data.sharedIndexes)
    sheetsWritten += 1
    sink.add(`## Sheet: ${sheet.name}`)

    let rowsWritten = 0
    let previousRowNumber = 0

    for (const row of data.rows) {
      const line = renderRow(row.cells, shared)

      if (line === null) {
        continue
      }

      hasContent = true
      rowsWritten += 1

      if (rowsWritten > 1) {
        sink.addBlankLines(
          Math.min(row.number - previousRowNumber - 1, ROW_GAP_MAX),
        )
      }

      previousRowNumber = row.number

      if (!sink.add(line, rowsWritten === 1 ? 'block' : 'line')) {
        break
      }
    }

    if (rowsWritten === 0 && !data.hasCellLimit) {
      sink.add('(empty sheet)')
    }

    if (data.hasMoreRows) {
      addTruncation(stats, 'rows_limit')
      sink.add(
        `[Truncated: this sheet has more than ${limits.rowsMax} rows; `
        + 'the rest are not included.]',
      )
    }

    if (data.hasDroppedColumns) {
      addTruncation(stats, 'columns_limit')
      sink.add(
        `[Truncated: columns beyond ${limits.columnsMax} are not included.]`,
      )
    }

    if (data.hasTruncatedCells) {
      addTruncation(stats, 'cell_chars_limit')
    }

    if (data.hasCellLimit || isCut) {
      addTruncation(stats, data.hasCellLimit ? 'cells_limit' : 'part_limit')
      sink.add('[Truncated: this sheet is too large; the rest is not included.]')
    }

    if (sink.isFull) {
      addTruncation(stats, 'text_limit')
      break
    }
  }

  if (workbook.sheets.length > sheetsIncluded) {
    sink.add(
      `[Truncated: only the first ${limits.sheetsMax} of `
      + `${workbook.sheets.length} sheets are included.]`,
    )
  }

  stats.sheets = sheetsWritten

  return { sink, hasContent }
}
