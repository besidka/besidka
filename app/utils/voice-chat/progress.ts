import type { UIMessage } from 'ai'
import { BESIDKA_TOOL_NAME_PREFIX } from '#shared/utils/besidka-tool-permissions'
import { CODE_EXECUTION_TOOL_NAME } from '#shared/utils/code-execution'
import { CONNECTOR_TOOL_NAME_PREFIX } from '#shared/utils/connectors-policy'
import {
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_TOOL_NAME,
} from '#shared/utils/documents'
import { isGoogleCalendarToolName } from '#shared/utils/google-calendar-tools'
import { isGoogleGmailToolName } from '#shared/utils/google-gmail-tools'
import { isGoogleToolName } from '#shared/utils/google-tool-approvals'
import type { VoiceReplyProgress } from '~/types/voice-call'
import { getToolPartName } from '~/utils/reasoning'

type MessagePart = UIMessage['parts'][number]

type StepKind
  = | 'web-search'
    | 'web-page'
    | 'chats'
    | 'memory'
    | 'knowledge'
    | 'calendar'
    | 'mail'
    | 'drive'
    | 'document'
    | 'document-read'
    | 'artifact'
    | 'image'
    | 'image-view'
    | 'code'
    | 'connector'
    | 'besidka'
    | 'tool'

interface ToolLikePart {
  state?: string
  input?: unknown
  output?: unknown
  preliminary?: boolean
}

/** What happens now, and what a finished one is called in a count. */
const STEP_TEXTS: Record<StepKind, { now: string, counted: string }> = {
  'web-search': { now: 'searching the web', counted: 'web searches' },
  'web-page': { now: 'reading a web page', counted: 'web pages read' },
  'chats': {
    now: 'looking through the earlier chats of the user',
    counted: 'looks into earlier chats',
  },
  'memory': {
    now: 'working with the saved memory of the user',
    counted: 'memory steps',
  },
  'knowledge': {
    now: 'reading the files of the project',
    counted: 'looks into project files',
  },
  'calendar': {
    now: 'working with the calendar',
    counted: 'calendar steps',
  },
  'mail': { now: 'working with the mail', counted: 'mail steps' },
  'drive': {
    now: 'working with files in Google Drive',
    counted: 'Google Drive steps',
  },
  'document': { now: 'writing a document', counted: 'documents made' },
  'document-read': {
    now: 'reading a document',
    counted: 'documents read',
  },
  'artifact': {
    now: 'building a page or drawing for the screen',
    counted: 'pages or drawings built',
  },
  'image': { now: 'making an image', counted: 'images made' },
  'image-view': { now: 'looking at images', counted: 'looks at images' },
  'code': { now: 'running code', counted: 'code runs' },
  'connector': {
    now: 'using a connected app',
    counted: 'steps in connected apps',
  },
  'besidka': {
    now: 'working in the Besidka account of the user',
    counted: 'steps in the Besidka account',
  },
  'tool': { now: 'using a tool', counted: 'tool steps' },
}

const STEP_KINDS_BY_TOOL = new Map<string, StepKind>([
  ['search_chats', 'chats'],
  ['read_chat', 'chats'],
  ['search_project_knowledge', 'knowledge'],
  ['read_project_knowledge', 'knowledge'],
  ['url_context', 'web-page'],
  ['web_fetch', 'web-page'],
  ['create_artifact', 'artifact'],
  ['update_artifact', 'artifact'],
  ['generate_image', 'image'],
  ['image_generation', 'image'],
  ['view_images', 'image-view'],
  [DOCUMENT_TOOL_NAME, 'document'],
  [DOCUMENT_READ_TOOL_NAME, 'document-read'],
  [CODE_EXECUTION_TOOL_NAME, 'code'],
])

const DOCUMENT_ITEMS = [
  ['slides', 'slides'],
  ['sheets', 'sheets'],
] as const

const RUNNING_STATES = new Set<string>(['input-streaming', 'input-available'])

/** A page of a text document holds about this many words. */
const WORDS_PER_PAGE = 400

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}
}

function getStepKind(toolName: string): StepKind {
  const known = STEP_KINDS_BY_TOOL.get(toolName)

  if (known) {
    return known
  }

  if (toolName.startsWith(CONNECTOR_TOOL_NAME_PREFIX)) {
    return 'connector'
  }

  if (toolName.startsWith(BESIDKA_TOOL_NAME_PREFIX)) {
    return 'besidka'
  }

  if (isGoogleCalendarToolName(toolName)) {
    return 'calendar'
  }

  if (isGoogleGmailToolName(toolName)) {
    return 'mail'
  }

  const isGoogleTool: boolean = isGoogleToolName(toolName)

  if (isGoogleTool) {
    return 'drive'
  }

  if (toolName.startsWith('memory_')) {
    return 'memory'
  }

  return toolName.includes('search') ? 'web-search' : 'tool'
}

/**
 * OpenAI and xAI report a page that the search opens, and a look for a word
 * on it, as one more search. A look for a word is no step of its own.
 */
function getSearchKind(part: ToolLikePart): StepKind | null {
  const { type } = readRecord(readRecord(part.output).action)

  if (type === 'findInPage') {
    return null
  }

  return type === 'openPage' ? 'web-page' : 'web-search'
}

function isRunning(part: ToolLikePart): boolean {
  return RUNNING_STATES.has(part.state ?? '')
    || (part.state === 'output-available' && part.preliminary === true)
}

/** The pages in a search result, in the shapes of the search providers. */
function listResultUrls(output: unknown): string[] {
  const record = readRecord(output)
  const results = [output, record.results, record.sources]
    .find(list => Array.isArray(list)) as unknown[] | undefined

  return (results ?? []).flatMap((result) => {
    const { url } = readRecord(result)

    return typeof url === 'string' ? [url] : []
  })
}

function countSources(parts: MessagePart[]): number {
  const urls = parts.flatMap((part) => {
    if (part.type === 'source-url') {
      return [part.url]
    }

    return getStepKind(getToolPartName(part)) === 'web-search'
      ? listResultUrls((part as ToolLikePart).output)
      : []
  })

  return new Set(urls).size
}

function countWords(value: unknown): number {
  if (typeof value === 'string') {
    return value.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
  }

  if (!value || typeof value !== 'object') {
    return 0
  }

  return Object.values(value).reduce<number>((sum, item) => {
    return sum + countWords(item)
  }, 0)
}

/** How much of the document, page or drawing is written so far. */
function describeSize(kind: StepKind, part: ToolLikePart): string {
  const input = readRecord(part.input)

  if (kind === 'artifact') {
    const content = typeof input.content === 'string' ? input.content : ''
    const lines = content ? content.split('\n').length : 0

    return lines > 1 ? `${lines} lines of it written` : ''
  }

  if (kind !== 'document') {
    return ''
  }

  const spec = { ...input, ...readRecord(input.spec) }

  for (const [key, name] of DOCUMENT_ITEMS) {
    const items = spec[key]

    if (Array.isArray(items) && items.length) {
      return `${items.length} ${name} of it written`
    }
  }

  const words = countWords(spec.blocks)
  const pages = Math.round(words / WORDS_PER_PAGE)

  if (pages > 1) {
    return `about ${pages} pages of it written`
  }

  return words ? `about ${words} words of it written` : ''
}

/**
 * What the chat model does right now and how far it is, for the voice to tell
 * while the user waits (BES-722). The voice provider gets kinds of steps and
 * counts only: never a search query, a name, an address or a result.
 */
export function describeVoiceProgress(
  messages: UIMessage[],
): VoiceReplyProgress {
  const questionIndex = messages.findLastIndex((message) => {
    return message.role === 'user'
  })
  const parts = messages
    .slice(questionIndex + 1)
    .flatMap(message => message.parts)
  const tools = parts.flatMap((part) => {
    const name = getToolPartName(part)

    return name
      ? [{ kind: getStepKind(name), part: part as ToolLikePart }]
      : []
  })
  const running = tools.findLast(tool => isRunning(tool.part))
  const counts = new Map<StepKind, number>()

  for (const { kind, part } of tools) {
    if (part.state !== 'output-available' || part.preliminary) {
      continue
    }

    const counted = kind === 'web-search' ? getSearchKind(part) : kind

    if (counted) {
      counts.set(counted, (counts.get(counted) ?? 0) + 1)
    }
  }

  const sources = countSources(parts)
  const facts = [...counts].map(([kind, count]) => {
    return `${STEP_TEXTS[kind].counted}: ${count}`
  })

  if (sources) {
    facts.push(`web pages in the search results: ${sources}`)
  }

  if (!running) {
    const isWriting = parts.at(-1)?.type === 'text'

    return { step: isWriting ? 'writing the answer' : 'thinking', facts }
  }

  const size = describeSize(running.kind, running.part)

  return {
    step: STEP_TEXTS[running.kind].now,
    facts: size ? [...facts, size] : facts,
  }
}
