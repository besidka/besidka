import { HIDDEN_CHARACTER_PATTERN } from '#shared/utils/skills/hidden-characters'
import {
  TOOL_APPROVAL_PREVIEW_MAX_LENGTH,
} from '#shared/utils/tool-approval-policy'

export const UPDATE_SKILL_TOOL_NAME = 'update_skill'

const CUT_NOTE = '\n\n(The text goes on. The review in Besidka shows all of it '
  + 'before the new version can be used.)'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function describeChange(change: unknown): string {
  if (!isRecord(change)) {
    return 'Unknown change'
  }

  if (change.op === 'put') {
    return `New text of ${String(change.path)}:\n\n${String(change.content)}`
  }

  if (change.op === 'delete') {
    return `Delete ${String(change.path)}`
  }

  if (change.op === 'rename') {
    return `Rename ${String(change.from)} to ${String(change.to)}`
  }

  return 'Unknown change'
}

const EMOJI_BEFORE_JOINER: Readonly<Record<string, RegExp>> = {
  '\u200D': /[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F]$/u,
  '\uFE0F': /\p{Extended_Pictographic}$/u,
}

/**
 * The text with every hidden character written as its code, such as
 * `[U+200B]`, so the card cannot hide a part of what is approved. The
 * joiners inside an emoji stay as they are, once each.
 */
function writeHiddenCharactersAsCodes(text: string): string {
  return text.replace(HIDDEN_CHARACTER_PATTERN, (character, offset) => {
    const isInEmoji = EMOJI_BEFORE_JOINER[character]
      ?.test(text.slice(Math.max(0, offset - 2), offset))

    if (isInEmoji) {
      return character
    }

    const code = character.codePointAt(0)!.toString(16).toUpperCase()

    return `[U+${code.padStart(4, '0')}]`
  })
}

function buildText(input: unknown): string {
  if (!isRecord(input)) {
    return ''
  }

  const parts = Array.isArray(input.changes)
    ? input.changes.map(describeChange)
    : []

  if (typeof input.command === 'string') {
    parts.push(`New command: ${input.command}`)
  } else if (input.command === null) {
    parts.push('Remove the command')
  }

  const text = parts.length > 1
    ? parts.map((part, index) => {
      return `${index + 1} of ${parts.length}. ${part}`
    }).join('\n\n')
    : parts[0] ?? ''

  return writeHiddenCharactersAsCodes(text)
}

/**
 * Whether the approval card can show everything an `update_skill` call would
 * save. Only then does the user's approval accept the update at once; a
 * longer text stays a pending update for the review in Besidka
 * (docs/skills.md, section 11).
 */
export function fitsSkillUpdatePreview(input: unknown): boolean {
  return buildText(input).length <= TOOL_APPROVAL_PREVIEW_MAX_LENGTH
}

/**
 * The text of an `update_skill` approval card: every file as it would be
 * saved, every delete and rename, and the command. A text over the card's
 * limit is cut and says so.
 */
export function buildSkillUpdatePreview(input: unknown): string | null {
  const text = buildText(input)

  if (!text.trim()) {
    return null
  }

  if (text.length <= TOOL_APPROVAL_PREVIEW_MAX_LENGTH) {
    return text
  }

  return text.slice(0, TOOL_APPROVAL_PREVIEW_MAX_LENGTH - CUT_NOTE.length)
    + CUT_NOTE
}
