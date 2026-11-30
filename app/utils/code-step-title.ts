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
const SANDBOX_INSTRUCTIONS = /\/home\/oai\/skills\/|SKILL\.md/
const FILE_STRUCTURE_TOOL
  = /\bzipfile\b|\bElementTree\b|\blxml\b|\bxml\.dom\b|\bunzip\b/
const OFFICE_FILE = /\.(?:xlsx|xlsm|docx|pptx)\b/i
const FILE_OR_PROCESS_ACCESS = /\bopen\s*\(|\/mnt\/|\$INPUT|\bsubprocess\b/
const QUOTED_TEXT = /(['"])([^'"\n]+?)\1/g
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

/**
 * The base name of the first quoted string in the code that ends in one of
 * `extensions`, shortened. A string with an f-string placeholder is skipped,
 * and a path is never shown whole.
 */
export function findCodeFileName(
  code: string,
  extensions: readonly string[] = NAMED_FILE_EXTENSIONS,
): string {
  for (const match of limitScannedCode(code).matchAll(QUOTED_TEXT)) {
    const text = match[2] ?? ''
    const lowerText = text.toLowerCase()

    if (!extensions.some(extension => lowerText.endsWith(extension))) {
      continue
    }

    const baseName = text.split(/[\\/]/).at(-1)?.trim() ?? ''

    if (!baseName || /[{}]/.test(baseName)) {
      continue
    }

    return shortenFileName(baseName)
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

/**
 * Ordered rules from the code a model ran to what the run did. The first
 * rule that matches names the step.
 */
const CODE_STEP_RULES: CodeStepRule[] = [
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
    matches: (code) => {
      return FILE_STRUCTURE_TOOL.test(code) && OFFICE_FILE.test(code)
    },
    title: fixedTitle(
      'Inspected the file structure',
      'Inspecting the file structure',
      'Tried to inspect the file structure',
    ),
  },
  {
    matches: isPlainCalculation,
    title: fixedTitle('Calculated', 'Calculating', 'Calculation failed'),
  },
]

/**
 * What a Run code call did, read from the code the model wrote: the past
 * tense once it finished, the present while it runs, and what it tried when
 * it failed. Only the first 20,000 characters (2,000 per line) are read. The
 * result is plain text built from model-written code, so it is only ever
 * rendered as text.
 */
export function getCodeStepTitle(
  code: string,
  language: CodeExecutionLanguage,
  state: CodeStepState,
): string {
  const scannedCode = limitScannedCode(code)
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
