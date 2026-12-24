import { needsSkillUpdateLicenseTick } from '#shared/utils/skills-policy'
import type { SkillFileDiff } from '#shared/utils/skills/diff'
import { getSkillFileKind } from '#shared/utils/skills/path'
import {
  joinPhrases,
  plainToken,
  pluralize,
  quoteText,
} from '~~/server/utils/besidka-tools/summary'
import type {
  BesidkaToolAnswer,
  BesidkaToolQuestion,
} from '~~/server/utils/besidka-tools/types'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  acceptApprovedUpdate,
  assertMcpSkillsAvailable,
  buildReviewUrl,
  buildUpdateReviewUrl,
  describePendingUpdate,
  describeReplacedUpdate,
  describeSkillState,
  loadSkillByReferenceOrNotFound,
  loadSkillOrNotFound,
  updateMcpSkill,
} from '~~/server/utils/mcp/private/skills'
import type {
  McpSkillContext,
  McpSkillUpdateInput,
} from '~~/server/utils/mcp/private/skills'
import { diffSkillVersions } from '~~/server/utils/skills/versions/diff'
import { loadVersionRow } from '~~/server/utils/skills/versions/read'
import type { SkillRow } from '~~/server/utils/skills/versions/read'

const QUESTION_FILES_SHOWN = 10
const QUESTION_HOSTS_SHOWN = 10
const QUESTION_PATH_MAX_CHARACTERS = 100

type SkillVersionDiff = Awaited<ReturnType<typeof diffSkillVersions>>

type SkillUpdateResult = Awaited<ReturnType<typeof updateMcpSkill>>

interface StagedUpdate {
  id: string
  name: string
  enabled: boolean
  pendingVersion: number
  replacedPendingVersion: number | null
  sha256: string
}

/** What the question was about. It travels through the client, signed. */
interface SkillQuestionData {
  skillId: string
  currentVersion: number
  pendingVersion: number
  /** Missing in a question asked before 2026-12-24. */
  replacedPendingVersion?: number | null
  sha256: string
}

function isSkillQuestionData(value: unknown): value is SkillQuestionData {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const data = value as Partial<SkillQuestionData>

  return typeof data.skillId === 'string'
    && typeof data.currentVersion === 'number'
    && typeof data.pendingVersion === 'number'
    && typeof data.sha256 === 'string'
}

/**
 * The staged update of a result a short question can cover, or null: nothing
 * was staged, it is accepted already, the skill still waits for a review, or
 * the call also changed the command, which always needs that review.
 */
function readStagedUpdate(
  input: McpSkillUpdateInput,
  result: SkillUpdateResult,
): StagedUpdate | null {
  if (
    input.command !== undefined
    || !('pendingVersion' in result)
    || typeof result.pendingVersion !== 'number'
    || result.status !== 'ready'
  ) {
    return null
  }

  return {
    id: result.id,
    name: result.name,
    enabled: result.enabled,
    pendingVersion: result.pendingVersion,
    replacedPendingVersion: result.replacedPendingVersion,
    sha256: result.sha256,
  }
}

/**
 * Whether the user has to see the text itself before accepting. A question
 * holds only a short summary, so hidden text, a strong highlight, a new or
 * changed script, a license to confirm, or a change too large to compare in
 * full goes to the review in Besidka instead.
 */
function needsFullReview(comparison: SkillVersionDiff): boolean {
  const { changes, diff, from, skipped, to } = comparison

  if (!changes || changes.isPartial || skipped.length > 0 || diff.truncated) {
    return true
  }

  if (changes.newScripts.length > 0 || diff.files.some((file) => {
    return file.status !== 'removed'
      && getSkillFileKind(file.path) === 'script'
  })) {
    return true
  }

  if (changes.newFindings.some((finding) => {
    return finding.severity === 'high' || finding.type === 'hidden-character'
  })) {
    return true
  }

  return needsSkillUpdateLicenseTick({
    pendingClass: to.licenseClass,
    pendingOrigin: to.origin,
    currentClass: from.licenseClass,
  })
}

function describeFile(file: SkillFileDiff): string {
  const path = quoteText(file.path, QUESTION_PATH_MAX_CHARACTERS)

  if (file.status === 'removed') {
    return `${path} (deleted)`
  }

  if (file.status === 'added') {
    return `${path} (new, ${pluralize(file.added, 'line')})`
  }

  return `${path} (${pluralize(file.added, 'line')} added, ${file.removed} `
    + 'removed)'
}

function listShown(values: string[], shown: number): string {
  const hidden = values.length - shown

  return joinPhrases(hidden > 0
    ? [...values.slice(0, shown), `${hidden} more`]
    : values)
}

function buildQuestionMessage(
  staged: StagedUpdate,
  comparison: SkillVersionDiff,
): string {
  const { changes, diff } = comparison
  const sentences = [
    `Use the new version of your skill ${plainToken(staged.name, 64)}?`,
    `Changed files: ${
      listShown(diff.files.map(describeFile), QUESTION_FILES_SHOWN)
    }.`,
  ]

  if (changes && changes.newHosts.length > 0) {
    sentences.push(`New links go to ${listShown(
      changes.newHosts.map(host => plainToken(host, 100)),
      QUESTION_HOSTS_SHOWN,
    )}.`)
  }

  if (changes && changes.changedSettings.length > 0) {
    sentences.push(`Changed settings: ${joinPhrases(
      changes.changedSettings.map(setting => setting.key),
    )}.`)
  }

  if (changes && changes.newFindings.length > 0) {
    sentences.push(`The scan marked ${
      pluralize(changes.newFindings.length, 'new place', 'new places')
    } to check.`)
  }

  if (staged.replacedPendingVersion !== null) {
    sentences.push(`This change replaced version ${
      staged.replacedPendingVersion
    }, an update that was still waiting for you, and does not contain its `
    + 'changes.')
  }

  sentences.push(
    staged.enabled
      ? 'The skill is on, so your chats use the new version at once.'
      : 'The skill is off and stays off.',
    'To read the full text first, keep the current version for now and open '
    + 'the skill in Besidka.',
  )

  return sentences.join(' ')
}

async function askAboutUpdate(
  context: McpSkillContext,
  staged: StagedUpdate,
  question: BesidkaToolQuestion,
): Promise<unknown | null> {
  try {
    const comparison = await diffSkillVersions({
      db: context.db,
      bucket: context.bucket,
      userId: context.userId,
      skillId: staged.id,
      version: staged.pendingVersion,
      includeChanges: true,
    })

    if (needsFullReview(comparison)) {
      return null
    }

    const data: SkillQuestionData = {
      skillId: staged.id,
      currentVersion: comparison.from.version,
      pendingVersion: staged.pendingVersion,
      replacedPendingVersion: staged.replacedPendingVersion,
      sha256: staged.sha256,
    }

    return await question.ask({
      message: buildQuestionMessage(staged, comparison),
      title: 'Your choice',
      yes: 'Use the new version',
      no: 'Keep the current version for now',
      data,
    })
  } catch (exception) {
    context.logger.set({
      attributes: {
        skills: { mcp: { questionFailure: exceptionSummary(exception) } },
      },
    })

    return null
  }
}

/**
 * Whether the version the question showed is in use already, because the
 * app sent the same answer twice or the user accepted it in Besidka. The
 * content decides: accepting an update gives it a new version number.
 */
async function isInUse(
  context: McpSkillContext,
  skill: SkillRow,
  data: SkillQuestionData,
): Promise<boolean> {
  const current = await loadVersionRow(
    context.db,
    context.userId,
    skill.id,
    skill.currentVersion,
  )

  return current?.sha256 === data.sha256
}

const UNACCEPTED_REASONS = {
  declined: 'The user chose to keep the current version for now. Do not send '
    + 'the same change again unless they ask for it.',
  unanswered: 'The user closed the question without an answer, so nothing '
    + 'changed.',
  outdated: 'The skill changed after the question was asked, so the update was '
    + 'not accepted.',
  invalid: 'The answer came too late or does not belong to this call, so '
    + 'nothing changed.',
} as const

/**
 * Finishes the call the user answered. It never saves files: it accepts the
 * exact version the question showed, in place of the version it was compared
 * with, or leaves the update waiting in Besidka.
 */
async function finishAnsweredUpdate(
  context: McpSkillContext,
  input: McpSkillUpdateInput,
  answer: BesidkaToolAnswer,
) {
  await assertMcpSkillsAvailable(context)

  const before = await loadSkillByReferenceOrNotFound(context, input.id)
  const data = answer.status !== 'invalid'
    && isSkillQuestionData(answer.data)
    && answer.data.skillId === before.id
    ? answer.data
    : null
  const isAlreadyCurrent = answer.status === 'accepted'
    && data !== null
    && await isInUse(context, before, data)
  const isOutdated = answer.status === 'accepted'
    && data !== null
    && !isAlreadyCurrent
    && before.currentVersion !== data.currentVersion
  const outcome = answer.status === 'accepted'
    && data
    && !isAlreadyCurrent
    && !isOutdated
    && before.status === 'ready'
    ? await acceptApprovedUpdate(context, { ...data, id: before.id })
    : null
  const isAccepted = isAlreadyCurrent
    || (outcome !== null && 'version' in outcome)
  const skill = await loadSkillOrNotFound(context, before.id)
  const replacedNote = describeReplacedUpdate(data?.replacedPendingVersion)
  const base = {
    id: skill.id,
    name: skill.name,
    accepted: isAccepted,
    enabled: skill.enabled,
    status: skill.status,
    version: skill.currentVersion,
    pendingVersion: skill.pendingVersion,
  }

  if (isAccepted) {
    const reviewUrl = buildReviewUrl(context.siteUrl, skill.id)

    return {
      ...base,
      reviewUrl,
      message: `The user accepted the update, so version ${
        skill.currentVersion
      } is now the current one. ${
        describeSkillState(skill, reviewUrl)
      }${replacedNote}`,
    }
  }

  const reason = answer.status === 'accepted' && data && !isOutdated
    ? `The update was not accepted. ${
      outcome && 'reason' in outcome ? outcome.reason : ''
    }`.trim()
    : UNACCEPTED_REASONS[
      isOutdated
        ? 'outdated'
        : answer.status === 'accepted' ? 'invalid' : answer.status
    ]
  const hasPending = skill.pendingVersion !== null
  const reviewUrl = hasPending
    ? buildUpdateReviewUrl(context.siteUrl, skill.id)
    : buildReviewUrl(context.siteUrl, skill.id)

  return {
    ...base,
    reviewUrl,
    message: hasPending
      ? `${reason} ${describePendingUpdate(skill, reviewUrl)}${replacedNote}`
      : `${reason} No update of this skill waits now.`,
  }
}

/**
 * `updateMcpSkill` for a connected app. When the app can show a question, the
 * user accepts the new version right there; in every other case the result
 * carries the link to the review in Besidka, as before.
 */
export async function updateMcpSkillWithQuestion(
  context: McpSkillContext,
  input: McpSkillUpdateInput,
  question?: BesidkaToolQuestion,
): Promise<unknown> {
  if (question?.answer) {
    return await finishAnsweredUpdate(context, input, question.answer)
  }

  const result = await updateMcpSkill(context, input)
  const staged = question?.canAsk ? readStagedUpdate(input, result) : null

  if (!question || !staged) {
    return result
  }

  return await askAboutUpdate(context, staged, question) ?? result
}
