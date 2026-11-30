import type { CodeExecutionLanguage } from '#shared/utils/code-execution'

export type CodeStepState = 'pending' | 'done' | 'failed'

interface StepTitle {
  done: string
  pending: string
  failed: string
}

interface StepVerbs {
  done: string
  pending: string
  infinitive: string
}

interface CodeStepRule {
  matches: (code: string, language: CodeExecutionLanguage) => boolean
  title: (code: string) => StepTitle
}

export const CODE_STEP_FILE_NAME_MAX_LENGTH = 40
export const CODE_STEP_SCAN_MAX_CHARS = 20_000
export const CODE_STEP_SCAN_LINE_MAX_CHARS = 2_000
const INTENT_MIN_CHARS = 3
const INTENT_MAX_CHARS = 80
const INTENT_TITLE_MAX_CHARS = 60

const SPREADSHEET_EXTENSIONS = ['.xlsx', '.xlsm', '.csv']
const DOCUMENT_EXTENSIONS = ['.docx']
const PRESENTATION_EXTENSIONS = ['.pptx']
const NAMED_FILE_EXTENSIONS = [
  ...SPREADSHEET_EXTENSIONS,
  ...DOCUMENT_EXTENSIONS,
  ...PRESENTATION_EXTENSIONS,
  '.pdf',
  '.png',
  '.json',
]

const SPREADSHEET_LIBRARY = /\b(?:openpyxl|pandas)\b|\bpd\./
const SPREADSHEET_LOAD = /\b(?:load_workbook|read_excel|read_csv)\s*\(/
const DATA_FRAME_SAVE = /\.(?:to_excel|to_csv)\s*\(/
const NAMED_SPREADSHEET_SAVE
  = /\.save\s*\(\s*(['"])[^'"\n]*\.(?:xlsx|xlsm|csv)\1/i
const OPENPYXL = /\bopenpyxl\b/
const ANY_SAVE = /\.save\s*\(/
const DOCUMENT_LIBRARY = /\b(?:from|import)\s+docx\b|\bDocument\s*\(/
const NEW_DOCUMENT = /\bDocument\s*\(\s*\)/
const PRESENTATION_LIBRARY = /\b(?:from|import)\s+pptx\b|\bPresentation\s*\(/
const NEW_PRESENTATION = /\bPresentation\s*\(\s*\)/
const CHART_LIBRARY = /\b(?:matplotlib|seaborn)\b|\b(?:plt|sns)\./
const PYTHON_FILE_LISTING
  = /\bos\.(?:listdir|walk|scandir)\s*\(|\bglob\s*\(|\.(?:iterdir|glob)\s*\(/
const SHELL_FILE_LISTING = /(?:^|[\s;&|(])(?:ls|find|tree)(?:\s|$)/m
const INPUT_LOCATION = /\/mnt\/data|\/mnt\/user-data|\$INPUT|INPUT_DIR/
const SANDBOX_INSTRUCTIONS = /\/home\/oai\/skills\b|SKILL\.md/
const FILE_STRUCTURE_TOOL
  = /\bzipfile\b|\bElementTree\b|\blxml\b|\bxml\.dom\b|\bunzip\b/
const OFFICE_FILE = /\.(?:xlsx|xlsm|docx|pptx)\b/i
const FILE_OR_PROCESS_ACCESS = /\bopen\s*\(|\/mnt\/|\$INPUT|\bsubprocess\b/
const QUOTED_TEXT = /(['"])([^'"\n]+?)\1/g
const ARTIFACT_FAMILY = /\b(Spreadsheet|Document|Presentation)File\b/
const ARTIFACT_IMPORT = /\.import_(?:xlsx|docx|pptx)\s*\(/
const ARTIFACT_INSPECT = /\.inspect\s*\(/
const ARTIFACT_EXPORT
  = /\.(?:export|to)_(?:xlsx|docx|pptx)\s*\(|\.save\s*\(/
const SPREADSHEET_PART = /(['"])\/?xl\//
const DOCUMENT_PART = /(['"])\/?word\//
const PRESENTATION_PART = /(['"])\/?ppt\//
const SPREADSHEET_FILE = /\.(?:xlsx|xlsm)\b/i
const DOCUMENT_FILE = /\.docx\b/i
const PRESENTATION_FILE = /\.pptx\b/i
const ZIP_OPEN = /\bZipFile\s*\(/
const ZIP_NAME_LIST = /\.(?:namelist|infolist)\s*\(/
const ZIP_WRITE
  = /\bwritestr\s*\(|\bZipFile\s*\([^\n]*?,\s*(?:mode\s*=\s*)?(['"])[wa]\1/
const ZIP_TEST = /\.testzip\s*\(/
const OUTPUT_VARIABLE
  = '(?:out|output|outfile|out_path|output_path|dest|dest_path|dst|target'
    + '|fixed|fixed_path|new_path|result_path|save_path|\\w+_out|\\w+_output)'
const OUTPUT_ASSIGNMENT = new RegExp(
  `\\b${OUTPUT_VARIABLE}\\s*=\\s*f?(['"])([^'"\\n]+?)\\1`,
  'g',
)
const SAVE_ARGUMENT
  = /\.(?:export_\w+|to_\w+|save)\s*\(\s*(['"])([^'"\n]+?)\1/g
const OUTPUT_REREAD = new RegExp(
  '\\b(?:load_workbook|read_excel|read_csv|ZipFile|Blob\\.load)\\s*\\(\\s*'
  + `${OUTPUT_VARIABLE}\\b`,
)
const INTENT_COMMENT_SKIPPED
  = /^(?:!|-\*-|(?:en)?coding\b|noqa\b|type:|pylint\b|fmt:|isort:|pragma\b|mypy:|vim:|flake8:|ruff:)/i
const IMPORT_LINE
  = /^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import\b.*|import[ \t]+(.+))$/gm

const CALCULATION_MODULES = new Set<string>([
  'math',
  'cmath',
  'statistics',
  'decimal',
  'fractions',
  'datetime',
  'random',
  'itertools',
  'functools',
  'collections',
  'numpy',
  'json',
  're',
])

const FALLBACK_SUBJECTS: Record<CodeExecutionLanguage, string> = {
  python: 'Python',
  bash: 'Bash',
  text: 'code',
}

function limitScannedCode(code: string): string {
  return code
    .slice(0, CODE_STEP_SCAN_MAX_CHARS)
    .split('\n')
    .map(line => line.slice(0, CODE_STEP_SCAN_LINE_MAX_CHARS))
    .join('\n')
}

function shortenFileName(name: string): string {
  if (name.length <= CODE_STEP_FILE_NAME_MAX_LENGTH) {
    return name
  }

  const extensionIndex = name.lastIndexOf('.')
  const extension = extensionIndex > 0 ? name.slice(extensionIndex) : ''
  const stemLength = CODE_STEP_FILE_NAME_MAX_LENGTH - extension.length - 1

  return `${name.slice(0, Math.max(stemLength, 1))}…${extension}`
}

function toFileName(text: string, extensions: readonly string[]): string {
  const lowerText = text.toLowerCase()

  if (!extensions.some(extension => lowerText.endsWith(extension))) {
    return ''
  }

  const baseName = text.split(/[\\/]/).at(-1)?.trim() ?? ''

  if (!baseName || /[{}*?]/.test(baseName)) {
    return ''
  }

  return shortenFileName(baseName)
}

/**
 * The base name of the first quoted string in the code that ends in one of
 * `extensions`, shortened. A string with an f-string placeholder or a
 * wildcard is skipped, and a path is never shown whole.
 */
export function findCodeFileName(
  code: string,
  extensions: readonly string[] = NAMED_FILE_EXTENSIONS,
): string {
  for (const match of limitScannedCode(code).matchAll(QUOTED_TEXT)) {
    const fileName = toFileName(match[2] ?? '', extensions)

    if (fileName) {
      return fileName
    }
  }

  return ''
}

function findOutputFileName(
  code: string,
  extensions: readonly string[],
): string {
  for (const pattern of [SAVE_ARGUMENT, OUTPUT_ASSIGNMENT]) {
    for (const match of code.matchAll(pattern)) {
      const fileName = toFileName(match[2] ?? '', extensions)

      if (fileName) {
        return fileName
      }
    }
  }

  return findCodeFileName(code, extensions)
}

interface OfficeKind {
  noun: string
  extensions: readonly string[]
}

const SPREADSHEET_KIND: OfficeKind = {
  noun: 'spreadsheet',
  extensions: ['.xlsx', '.xlsm'],
}
const DOCUMENT_KIND: OfficeKind = {
  noun: 'document',
  extensions: DOCUMENT_EXTENSIONS,
}
const PRESENTATION_KIND: OfficeKind = {
  noun: 'presentation',
  extensions: PRESENTATION_EXTENSIONS,
}
const GENERIC_KIND: OfficeKind = {
  noun: 'file',
  extensions: ['.xlsx', '.xlsm', '.docx', '.pptx'],
}

function detectOfficeKind(code: string): OfficeKind | null {
  if (SPREADSHEET_PART.test(code)) {
    return SPREADSHEET_KIND
  }

  if (DOCUMENT_PART.test(code)) {
    return DOCUMENT_KIND
  }

  if (PRESENTATION_PART.test(code)) {
    return PRESENTATION_KIND
  }

  if (SPREADSHEET_FILE.test(code)) {
    return SPREADSHEET_KIND
  }

  if (DOCUMENT_FILE.test(code)) {
    return DOCUMENT_KIND
  }

  return PRESENTATION_FILE.test(code) ? PRESENTATION_KIND : null
}

function getArtifactKind(code: string): OfficeKind | null {
  const family = ARTIFACT_FAMILY.exec(code)?.[1]

  if (family === 'Spreadsheet') {
    return SPREADSHEET_KIND
  }

  if (family === 'Document') {
    return DOCUMENT_KIND
  }

  return family === 'Presentation' ? PRESENTATION_KIND : null
}

function getIntentComment(
  code: string,
  language: CodeExecutionLanguage,
): string {
  if (language === 'text') {
    return ''
  }

  for (const line of code.split('\n')) {
    const trimmedLine = line.trim()

    if (!trimmedLine) {
      continue
    }

    if (!trimmedLine.startsWith('#')) {
      return ''
    }

    const text = trimmedLine.replace(/^#+\s*/, '').replace(/[\s.:]+$/, '')
    const isUsable = text.length >= INTENT_MIN_CHARS
      && text.length <= INTENT_MAX_CHARS
      && /\p{L}/u.test(text)
      && !INTENT_COMMENT_SKIPPED.test(text)

    if (!isUsable) {
      continue
    }

    const sentence = `${text.charAt(0).toUpperCase()}${text.slice(1)}`

    if (sentence.length <= INTENT_TITLE_MAX_CHARS) {
      return sentence
    }

    return `${sentence.slice(0, INTENT_TITLE_MAX_CHARS).trimEnd()}…`
  }

  return ''
}

function getImportedModules(code: string): string[] {
  const modules: string[] = []

  for (const match of code.matchAll(IMPORT_LINE)) {
    if (match[1]) {
      modules.push(match[1].split('.')[0] ?? '')

      continue
    }

    for (const entry of (match[2] ?? '').split(',')) {
      const name = entry.trim().split(/\s+/)[0]?.split('.')[0]

      if (name) {
        modules.push(name)
      }
    }
  }

  return modules
}

function isPlainCalculation(
  code: string,
  language: CodeExecutionLanguage,
): boolean {
  if (language !== 'python' || !code.trim()) {
    return false
  }

  if (FILE_OR_PROCESS_ACCESS.test(code) || findCodeFileName(code)) {
    return false
  }

  return getImportedModules(code).every((module) => {
    return CALCULATION_MODULES.has(module)
  })
}

function usesSpreadsheet(code: string): boolean {
  return SPREADSHEET_LIBRARY.test(code)
}

function savesSpreadsheet(code: string): boolean {
  return DATA_FRAME_SAVE.test(code)
    || NAMED_SPREADSHEET_SAVE.test(code)
    || (OPENPYXL.test(code) && ANY_SAVE.test(code))
}

function fileTitle(
  verbs: StepVerbs,
  noun: string,
  extensions: readonly string[],
): (code: string) => StepTitle {
  return (code) => {
    const fileName = findCodeFileName(code, extensions)
    const object = fileName ? `${noun} ${fileName}` : `a ${noun}`

    return {
      done: `${verbs.done} ${object}`,
      pending: `${verbs.pending} ${object}`,
      failed: `Tried to ${verbs.infinitive} ${object}`,
    }
  }
}

function fixedTitle(
  done: string,
  pending: string,
  failed: string,
): () => StepTitle {
  return () => ({ done, pending, failed })
}

const EDITED = { done: 'Edited', pending: 'Editing', infinitive: 'edit' }
const READ = { done: 'Read', pending: 'Reading', infinitive: 'read' }
const CREATED = { done: 'Created', pending: 'Creating', infinitive: 'create' }
const OPENED = { done: 'Opened', pending: 'Opening', infinitive: 'open' }
const SAVED = { done: 'Saved', pending: 'Saving', infinitive: 'save' }
const CHECKED = { done: 'Checked', pending: 'Checking', infinitive: 'check' }

function officeTitle(
  verbs: StepVerbs,
  article: string,
  kind: OfficeKind,
  fileName: string,
): StepTitle {
  const object = fileName
    ? `${kind.noun} ${fileName}`
    : `${article} ${kind.noun}`

  return {
    done: `${verbs.done} ${object}`,
    pending: `${verbs.pending} ${object}`,
    failed: `Tried to ${verbs.infinitive} ${object}`,
  }
}

function inspectedTitle(kind: OfficeKind): StepTitle {
  const object = `the ${kind.noun}'s structure`

  return {
    done: `Inspected ${object}`,
    pending: `Inspecting ${object}`,
    failed: `Tried to inspect ${object}`,
  }
}

function usesArtifactTool(code: string): boolean {
  return ARTIFACT_FAMILY.test(code) && (
    ARTIFACT_IMPORT.test(code)
    || ARTIFACT_INSPECT.test(code)
    || ARTIFACT_EXPORT.test(code)
  )
}

function artifactTitle(code: string): StepTitle {
  const kind = getArtifactKind(code) ?? SPREADSHEET_KIND

  if (ARTIFACT_EXPORT.test(code)) {
    const verbs = ARTIFACT_IMPORT.test(code) ? EDITED : SAVED

    return officeTitle(
      verbs,
      'a',
      kind,
      findOutputFileName(code, kind.extensions),
    )
  }

  const verbs = ARTIFACT_IMPORT.test(code) ? OPENED : READ

  return officeTitle(
    verbs,
    'a',
    kind,
    findCodeFileName(code, kind.extensions),
  )
}

function readsArchiveStructure(code: string): boolean {
  if (SPREADSHEET_PART.test(code)
    || DOCUMENT_PART.test(code)
    || PRESENTATION_PART.test(code)) {
    return true
  }

  if (ZIP_OPEN.test(code)) {
    return detectOfficeKind(code) !== null || ZIP_NAME_LIST.test(code)
  }

  return FILE_STRUCTURE_TOOL.test(code) && OFFICE_FILE.test(code)
}

function rewritesArchive(code: string): boolean {
  return detectOfficeKind(code) !== null && ZIP_WRITE.test(code)
}

function checksOutput(code: string): boolean {
  if (ZIP_TEST.test(code)) {
    return true
  }

  return OUTPUT_REREAD.test(code) && !savesSpreadsheet(code)
}

function checkedTitle(code: string): StepTitle {
  const kind = detectOfficeKind(code)
    ?? (SPREADSHEET_LOAD.test(code) ? SPREADSHEET_KIND : GENERIC_KIND)

  return officeTitle(
    CHECKED,
    'the',
    kind,
    findOutputFileName(code, kind.extensions),
  )
}

/**
 * Ordered rules from the code a model ran to what the run did. The first
 * rule that matches names the step.
 */
const CODE_STEP_RULES: CodeStepRule[] = [
  {
    matches: usesArtifactTool,
    title: artifactTitle,
  },
  {
    matches: rewritesArchive,
    title: (code) => {
      const kind = detectOfficeKind(code) ?? GENERIC_KIND

      return officeTitle(
        EDITED,
        'a',
        kind,
        findOutputFileName(code, kind.extensions),
      )
    },
  },
  {
    matches: checksOutput,
    title: checkedTitle,
  },
  {
    matches: readsArchiveStructure,
    title: code => inspectedTitle(detectOfficeKind(code) ?? GENERIC_KIND),
  },
  {
    matches: (code) => {
      return usesSpreadsheet(code)
        && SPREADSHEET_LOAD.test(code)
        && savesSpreadsheet(code)
    },
    title: fileTitle(EDITED, 'spreadsheet', SPREADSHEET_EXTENSIONS),
  },
  {
    matches: (code) => {
      return usesSpreadsheet(code) && SPREADSHEET_LOAD.test(code)
    },
    title: fileTitle(READ, 'spreadsheet', SPREADSHEET_EXTENSIONS),
  },
  {
    matches: (code) => {
      return usesSpreadsheet(code) && savesSpreadsheet(code)
    },
    title: fileTitle(CREATED, 'spreadsheet', SPREADSHEET_EXTENSIONS),
  },
  {
    matches: (code) => {
      return DOCUMENT_LIBRARY.test(code) && NEW_DOCUMENT.test(code)
    },
    title: fileTitle(CREATED, 'document', DOCUMENT_EXTENSIONS),
  },
  {
    matches: code => DOCUMENT_LIBRARY.test(code),
    title: fileTitle(EDITED, 'document', DOCUMENT_EXTENSIONS),
  },
  {
    matches: (code) => {
      return PRESENTATION_LIBRARY.test(code) && NEW_PRESENTATION.test(code)
    },
    title: fileTitle(CREATED, 'presentation', PRESENTATION_EXTENSIONS),
  },
  {
    matches: code => PRESENTATION_LIBRARY.test(code),
    title: fileTitle(EDITED, 'presentation', PRESENTATION_EXTENSIONS),
  },
  {
    matches: code => CHART_LIBRARY.test(code),
    title: fixedTitle(
      'Drew a chart',
      'Drawing a chart',
      'Tried to draw a chart',
    ),
  },
  {
    matches: (code, language) => {
      const listing = language === 'bash'
        ? SHELL_FILE_LISTING
        : PYTHON_FILE_LISTING

      return listing.test(code) && INPUT_LOCATION.test(code)
    },
    title: fixedTitle(
      'Looked at the attached files',
      'Looking at the attached files',
      'Tried to look at the attached files',
    ),
  },
  {
    matches: code => SANDBOX_INSTRUCTIONS.test(code),
    title: fixedTitle(
      'Read the sandbox\'s instructions',
      'Reading the sandbox\'s instructions',
      'Tried to read the sandbox\'s instructions',
    ),
  },
  {
    matches: isPlainCalculation,
    title: fixedTitle('Calculated', 'Calculating', 'Calculation failed'),
  },
]

/**
 * What a Run code call did, read from the code the model wrote: a leading
 * `#` comment of 3 to 80 characters names the step first, then the ordered
 * rules. The past tense once it finished, the present while it runs, and what
 * it tried when it failed. Only the first 20,000 characters (2,000 per line)
 * are read. The result is plain text built from model-written code, so it is
 * only ever rendered as text.
 */
export function getCodeStepTitle(
  code: string,
  language: CodeExecutionLanguage,
  state: CodeStepState,
): string {
  const scannedCode = limitScannedCode(code)
  const intent = getIntentComment(scannedCode, language)

  if (intent) {
    return {
      done: intent,
      pending: intent,
      failed: `Failed: ${intent}`,
    }[state]
  }

  const rule = CODE_STEP_RULES.find(candidate => candidate.matches(
    scannedCode,
    language,
  ))

  if (rule) {
    return rule.title(scannedCode)[state]
  }

  const subject = FALLBACK_SUBJECTS[language]

  if (state === 'pending') {
    return `Running ${subject}`
  }

  return state === 'failed' ? `${subject} run failed` : `Ran ${subject}`
}
