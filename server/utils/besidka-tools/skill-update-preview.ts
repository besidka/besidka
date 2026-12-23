import { parseSkillMarkdown } from '#shared/utils/skills/frontmatter'
import { HIDDEN_CHARACTER_PATTERN } from '#shared/utils/skills/hidden-characters'
import { SKILL_MD_FILE_NAME } from '#shared/utils/skills/path'
import {
  TOOL_APPROVAL_PREVIEW_MAX_LENGTH,
} from '#shared/utils/tool-approval-policy'

export const UPDATE_SKILL_TOOL_NAME = 'update_skill'

export const SKILL_UPDATE_COMMAND_REFUSED_MESSAGE = 'This chat holds content '
  + 'from Google, so Besidka changes only the files of a skill here, not its '
  + 'command. Nothing was changed. Call the tool again without command, and tell the user to '
  + 'change the command in Besidka or in a chat without Google content.'

export const SKILL_UPDATE_NOT_APPROVED_MESSAGE = 'This chat holds content '
  + 'from Google now, so the user has to see the new text and approve it '
  + 'first. Nothing was changed. Call the tool again with the same input: '
  + 'Besidka then asks the user.'

export const SKILL_UPDATE_TOO_LONG_MESSAGE = 'This chat holds content from '
  + 'Google, so Besidka changes a skill here only after the user saw the '
  + 'whole new text on the approval card, and this text is longer than the '
  + `card can show (${TOOL_APPROVAL_PREVIEW_MAX_LENGTH} characters). Nothing `
  + 'was changed. Send only the files that change, make the text shorter, or '
  + 'tell the user to do this in a chat without Google content.'

const CUT_NOTE = '\n\n(The text goes on. The review in Besidka shows all of it '
  + 'before the new version can be used.)'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * The input of an `update_skill` call from a chat as Besidka shows and runs
 * it. Some models fill every optional field, so `command: null` next to file
 * changes is left out: otherwise a fix of the text would also remove the
 * command. Alone, null still removes it.
 */
export function normalizeSkillUpdateInput(input: unknown): unknown {
  if (
    !isRecord(input)
    || input.command !== null
    || !Array.isArray(input.changes)
    || input.changes.length === 0
  ) {
    return input
  }

  const { command: _command, ...rest } = input

  return rest
}

/**
 * Why a call can never be saved, whatever the user answers, or null: the new
 * SKILL.md has no valid name and description at its top.
 */
export function refuseInvalidSkillMarkdown(input: unknown): string | null {
  if (!isRecord(input) || !Array.isArray(input.changes)) {
    return null
  }

  const skillMarkdown = input.changes.findLast((change) => {
    return isRecord(change)
      && change.op === 'put'
      && change.path === SKILL_MD_FILE_NAME
  })

  if (typeof skillMarkdown?.content !== 'string') {
    return null
  }

  const parsed = parseSkillMarkdown(skillMarkdown.content)

  return parsed.ok
    ? null
    : `${parsed.message}. Nothing was changed, and the user was not asked. `
      + 'Read the file with get_skill and path SKILL.md, because the text of '
      + 'a running skill has no such block. Then call the tool again with the '
      + 'whole SKILL.md, the block between the --- lines at its top included.'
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

function buildText(callInput: unknown): string {
  const input = normalizeSkillUpdateInput(callInput)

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
 * save. Only then does the user's approval accept the update at once. A
 * longer text stays a pending update for the review in Besidka, and in a chat
 * that holds Google data it is refused, because the Privacy Policy promises
 * that a skill changes there only after the user approved the exact new text
 * (docs/skills.md, section 11).
 */
export function fitsSkillUpdatePreview(input: unknown): boolean {
  return buildText(input).length <= TOOL_APPROVAL_PREVIEW_MAX_LENGTH
}

/**
 * Why an `update_skill` call is refused in a chat that holds Google data
 * before anyone is asked, or null. A new command switches the skill off until
 * a review in Besidka, so only files change there.
 */
export function refuseSkillUpdateInGoogleChat(
  callInput: unknown,
): string | null {
  const input = normalizeSkillUpdateInput(callInput)

  if (isRecord(input) && input.command !== undefined) {
    return SKILL_UPDATE_COMMAND_REFUSED_MESSAGE
  }

  return fitsSkillUpdatePreview(input) ? null : SKILL_UPDATE_TOO_LONG_MESSAGE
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
