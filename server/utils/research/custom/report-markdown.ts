/**
 * Makes the Markdown of a report safe to check: afterwards nothing in it can
 * become a link, an image or a component, except what Besidka adds itself.
 * The text comes from a model that has read pages nobody vouches for.
 */

const OPENING_FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/

const CHARACTER_REFERENCE = /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,7}));/gi

/** Every named reference that can hide a part of a link. */
const NAMED_CHARACTERS: Record<string, string> = {
  amp: '&',
  bsol: '\\',
  colon: ':',
  grave: '`',
  gt: '>',
  lbrace: '{',
  lbrack: '[',
  lcub: '{',
  lpar: '(',
  lsqb: '[',
  lt: '<',
  newline: ' ',
  period: '.',
  rbrace: '}',
  rbrack: ']',
  rcub: '}',
  rpar: ')',
  rsqb: ']',
  sol: '/',
  tab: ' ',
}

export interface MarkdownSegment {
  text: string
  isCode: boolean
}

function toCharacter(code: number): string {
  if (code < 32 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) {
    return ' '
  }

  return String.fromCodePoint(code)
}

function decodeReferences(text: string): string {
  let decoded = text
  let previous: string

  do {
    previous = decoded
    decoded = previous.replace(
      CHARACTER_REFERENCE,
      (match, decimal?: string, hex?: string, name?: string) => {
        if (name) {
          return NAMED_CHARACTERS[name.toLowerCase()] ?? match
        }

        return toCharacter(
          decimal ? Number(decimal) : Number.parseInt(hex!, 16),
        )
      },
    )
  } while (decoded !== previous)

  return decoded
}

/** A second backslash would turn off the one that turns off a character. */
function joinBackslashes(text: string): string {
  return text.replace(/\\{2,}/g, '\\')
}

/**
 * Shows every address as plain text, the way a parser reads it: without
 * character references and without a backslash inside.
 */
export function revealAddresses(prose: string): string {
  return joinBackslashes(decodeReferences(prose))
    .replace(/(?<=\S)\\(?=[:/.]\S)/g, '')
}

/** A `<br>` with the spaces after it, and what ends its line or cell. */
const LINE_BREAK_TAG = /\\?<br[ \t]{0,9}\/?>[ \t]{0,9}(?=(\n|\||$)?)/gi

function toLineBreakText(_tag: string, end: string | undefined): string {
  return end === undefined ? ' · ' : ' '
}

/**
 * Turns off all Markdown that can carry an address. What stays is text,
 * headings, lists, tables and emphasis. HTML shows as text, so a line break
 * tag, which models write in table cells, becomes a separator.
 */
export function disableMarkdownLinks(prose: string): string {
  return joinBackslashes(prose)
    .replace(LINE_BREAK_TAG, toLineBreakText)
    .replace(/\](?=[(:{])/g, ']\\')
    .replace(/\\?\[(?![^[\]]*\])/g, '\\[')
    .replace(/\\?\{/g, '\\{')
    .replace(/\\?<(?=[a-z/!?])/gi, '\\<')
    .replace(/\\?:(?=:)/g, '\\:')
    .replace(/(?<![\w\\]):(?=[a-z])/gi, '\\:')
    .replace(/\\?`/g, '\\`')
    .replace(/\\?~(?=~~)/g, '\\~')
}

/**
 * Code spans of one line. Anything less clear counts as prose, and so does a
 * span with a `|`: in a row of a table that sign can end the cell before the
 * span does.
 */
function splitCodeSpans(line: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = []
  const runs = /\\[\s\S]|(`+)/g
  let proseStart = 0
  let match = runs.exec(line)

  while (match) {
    const run = match[1]

    if (run) {
      const start = match.index
      const rest = line.slice(start + run.length)
      const closing = new RegExp(`(?<!\`)${run}(?!\`)`).exec(rest)

      if (closing && !rest.slice(0, closing.index).includes('|')) {
        const end = start + run.length + closing.index + run.length

        segments.push(
          { text: line.slice(proseStart, start), isCode: false },
          { text: line.slice(start, end), isCode: true },
        )
        proseStart = end
        runs.lastIndex = end
      }
    }

    match = runs.exec(line)
  }

  segments.push({ text: line.slice(proseStart), isCode: false })

  return segments
}

/**
 * Splits a text into prose and code. A block counts as code only when its
 * fence starts the line: the end of a block inside a list or a quote depends
 * on the indentation of what follows, so such a block is checked as prose.
 */
export function splitMarkdownCode(text: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = []
  let fence: string | null = null

  function add(segment: MarkdownSegment): void {
    const last = segments.at(-1)

    if (last && last.isCode === segment.isCode) {
      last.text += segment.text
    } else if (segment.text) {
      segments.push({ ...segment })
    }
  }

  const lines = text.replace(/\r\n?/g, '\n').split(/(?<=\n)/)

  for (const line of lines) {
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1]

      add({ text: line, isCode: true })

      if (closing?.startsWith(fence)) {
        fence = null
      }

      continue
    }

    fence = OPENING_FENCE.exec(line.trimEnd())?.[1] ?? null

    if (fence) {
      add({ text: line, isCode: true })
    } else {
      splitCodeSpans(line).forEach(add)
    }
  }

  return segments
}

/** Models like to send a whole report as one block of Markdown code. */
export function unwrapMarkdownFence(text: string): string {
  const trimmed = text.trim()
  const opening = /^(`{3,}|~{3,}) *(?:markdown|md)? *\n/i.exec(trimmed)

  if (!opening) {
    return trimmed
  }

  const isLabeled = /[a-z]/i.test(opening[0])
  const body = trimmed.slice(opening[0].length)
  const isClosed = body.endsWith(`\n${opening[1]}`)

  if (!isLabeled && !(isClosed && /^#{1,6} /.test(body.trimStart()))) {
    return trimmed
  }

  return (isClosed ? body.slice(0, -opening[1]!.length) : body).trim()
}

/** A text that starts with `---` would hide its beginning as front matter. */
export function dropLeadingRules(text: string): string {
  return text.replace(/^(?:\s*-{3,}[^\n]*(?:\n|$))+/, '').trimStart()
}
