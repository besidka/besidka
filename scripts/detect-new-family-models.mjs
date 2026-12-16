/**
 * Pure detection logic behind scripts/propose-new-family-drafts.mjs: given
 * the curated provider files, the raw models.dev catalog and the reviewed
 * list, find new upstream chat models that the same-family successor
 * detector (scripts/detect-model-successors.mjs) cannot propose: a new
 * family, a new price tier, or a family whose template needs a human. Each
 * one becomes a draft curated entry in the weekly refresh PR, which then
 * opens as a draft, so a human reviews it before anything is curated
 * (BES-623). Kept apart from the CLI (no network calls or file writes) so
 * it can be unit tested directly.
 */

import {
  DECLINED_IDS,
  compareModelVersions,
  hasCompleteSnapshotFields,
  isSafeModelId,
  parseModelFamily,
} from './detect-model-successors.mjs'

export const MAX_DRAFTS_PER_RUN = 3

/**
 * A model released longer ago than this was seen by earlier runs and left
 * uncurated on purpose, or predates this automation; it stays in the
 * unreviewed list without a draft.
 */
export const MAX_DRAFT_AGE_DAYS = 120

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Upstream ids that are aliases, previews or dated snapshots of another
 * model. They stay in the unreviewed list for a human, but never get a
 * draft entry.
 */
const SKIPPED_ID_PATTERNS = [
  /latest/,
  /preview/,
  /-exp(?:-|$)/,
  /-\d{8}$/,
  /-\d{4}-\d{2}-\d{2}$/,
  /-\d{4}$/,
]

export function isSkippedDraftId(id) {
  return SKIPPED_ID_PATTERNS.some(pattern => pattern.test(id))
}

function hasOnlyTokensPrice(model) {
  const priceKeys = Object.keys(model.price ?? {})

  return priceKeys.length === 1
    && priceKeys[0] === 'tokens'
    && model.price.tokens === 1_000_000
}

/**
 * Curated models a draft may copy its tools and reasoning from: plain chat
 * models with a per-token price, no lifecycle state, no research or image
 * block and no always-on reasoning flag.
 */
export function isDraftTemplate(model) {
  return !model.research
    && !model.imageGeneration
    && !model.status
    && !model.retiredAt
    && !model.reasoningAlwaysOn
    && hasOnlyTokensPrice(model)
}

function priceDistance(candidateCost, templateCost) {
  return Math.abs(Math.log(candidateCost.input / templateCost.input))
    + Math.abs(Math.log(candidateCost.output / templateCost.output))
}

function isPositiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function hasPositiveCost(upstreamModel) {
  return isPositiveNumber(upstreamModel?.cost?.input)
    && isPositiveNumber(upstreamModel?.cost?.output)
}

const RELEASE_DATE_PATTERN = /^\d{4}-\d{2}(?:-\d{2})?$/

/**
 * Upstream text that goes into the report, which the workflow prints inside
 * a code fence in the PR body: no backticks, control characters or line
 * breaks, and a bounded length.
 */
export function toReportText(value, maxLength = 80) {
  const characters = [...String(value ?? '')].map((character) => {
    const codePoint = character.codePointAt(0) ?? 0
    const isControl = codePoint < 0x20 || codePoint === 0x7f

    return isControl || character === '`' ? ' ' : character
  })

  return characters.join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function tokenizeModelId(id) {
  return id.split(/[-.]/)
}

/**
 * True when every token of `curatedId` starts `candidateId` in order:
 * `gpt-6.3-astra` is a base of `gpt-6.3-astra-healthcare`, and
 * `kimi-k3.1-pro` of `kimi-k3.1-pro-highspeed`.
 */
function isBaseModelId(curatedId, candidateId) {
  const curatedTokens = tokenizeModelId(curatedId)
  const candidateTokens = tokenizeModelId(candidateId)

  return curatedTokens.length < candidateTokens.length
    && curatedTokens.every((token, index) => {
      return candidateTokens[index] === token
    })
}

/**
 * The curated model a draft copies its tools and reasoning from, among
 * templates whose reasoning support matches models.dev's `reasoning` flag.
 * A variant of a curated model (`<curated id>-<suffix>`) copies that model,
 * the longest such id first. Any other candidate copies the model closest
 * in price; ties go to the model listed first, the newest in a newest-first
 * file.
 */
export function pickDraftTemplate(
  provider,
  candidateId,
  upstreamModel,
  remoteModels,
) {
  let bestBase = null
  let bestByPrice = null

  for (const model of provider.models) {
    if (!isDraftTemplate(model)) {
      continue
    }

    if (Boolean(model.reasoning) !== Boolean(upstreamModel.reasoning)) {
      continue
    }

    if (
      isBaseModelId(model.id, candidateId)
      && (!bestBase || model.id.length > bestBase.id.length)
    ) {
      bestBase = model
    }

    const templateUpstream = remoteModels[model.id]

    if (!hasPositiveCost(templateUpstream)) {
      continue
    }

    const distance = priceDistance(upstreamModel.cost, templateUpstream.cost)

    if (!bestByPrice || distance < bestByPrice.distance) {
      bestByPrice = { template: model, distance }
    }
  }

  return bestBase ?? bestByPrice?.template ?? null
}

function isRecentRelease(releaseDate, now, maxAgeDays) {
  if (!RELEASE_DATE_PATTERN.test(releaseDate ?? '')) {
    return false
  }

  const releasedAt = Date.parse(releaseDate)

  if (Number.isNaN(releasedAt)) {
    return false
  }

  return now.getTime() - releasedAt <= maxAgeDays * DAY_MS
}

function familyKey(providerId, modelId) {
  const parsed = parseModelFamily(modelId)

  return parsed ? `${providerId}:${parsed.family}` : `${providerId}:${modelId}`
}

/**
 * Keeps only the newest version of each family among the candidates, so
 * `gpt-6-astra-healthcare` and `gpt-6.2-astra-healthcare` give way to
 * `gpt-6.3-astra-healthcare`.
 */
function keepNewestOfEachFamily(candidates) {
  const newestByFamily = new Map()

  for (const candidate of candidates) {
    const key = familyKey(candidate.providerId, candidate.modelId)
    const current = newestByFamily.get(key)

    if (!current || isNewerVersion(candidate.modelId, current.modelId)) {
      newestByFamily.set(key, candidate)
    }
  }

  return [...newestByFamily.values()]
}

function isNewerVersion(candidateId, currentId) {
  const candidate = parseModelFamily(candidateId)
  const current = parseModelFamily(currentId)

  if (!candidate || !current) {
    return false
  }

  return compareModelVersions(candidate.version, current.version) > 0
}

function isNewerThanCuratedFamily(candidateId, curatedIds) {
  const parsedCandidate = parseModelFamily(candidateId)

  if (!parsedCandidate) {
    return true
  }

  for (const curatedId of curatedIds) {
    const parsedCurated = parseModelFamily(curatedId)

    if (parsedCurated?.family !== parsedCandidate.family) {
      continue
    }

    if (
      compareModelVersions(parsedCandidate.version, parsedCurated.version)
      <= 0
    ) {
      return false
    }
  }

  return true
}

function isEligibleUpstreamModel(upstreamModel) {
  return upstreamModel.tool_call === true
    && !upstreamModel.status
    && upstreamModel.modalities?.input?.includes('text')
    && upstreamModel.modalities?.output?.includes('text')
    && hasCompleteSnapshotFields(upstreamModel)
    && hasPositiveCost(upstreamModel)
}

/**
 * @param {object} input
 * @param {object[]} input.providers curated provider objects
 * @param {object} input.catalog the models.dev catalog
 * @param {object} input.reviewedList the parsed
 *   providers/data/reviewed-uncurated-models.json
 * @param {Set<string>} [input.excludedIds] ids the successor detector
 *   proposes this run
 * @param {number} [input.limit] most drafts to return
 * @param {number} [input.maxAgeDays] oldest release to draft, in days
 * @param {Date} [input.now] the current time
 * @returns {{ drafts: object[], skipped: object[] }} drafts sorted by
 *   release date, newest first; `skipped` lists the eligible ids left out
 *   by the limit or for lack of a template
 */
export function findNewFamilyDrafts({
  providers,
  catalog,
  reviewedList,
  excludedIds = new Set(),
  limit = MAX_DRAFTS_PER_RUN,
  maxAgeDays = MAX_DRAFT_AGE_DAYS,
  now = new Date(),
}) {
  const candidates = []
  const skipped = []

  for (const provider of providers) {
    const modelsDevKey = provider.modelsDevKey ?? provider.id
    const remoteModels = catalog[modelsDevKey]?.models ?? {}
    const curatedIds = provider.models.map(model => model.id)
    const curatedIdSet = new Set(curatedIds)
    const reviewedIds = new Set(
      Object.keys(reviewedList.providers?.[provider.id] ?? {}),
    )

    for (const [candidateId, upstreamModel] of Object.entries(remoteModels)) {
      if (!isSafeModelId(candidateId)) {
        continue
      }

      if (
        curatedIdSet.has(candidateId)
        || reviewedIds.has(candidateId)
        || excludedIds.has(candidateId)
        || DECLINED_IDS.includes(candidateId)
        || isSkippedDraftId(candidateId)
        || !isEligibleUpstreamModel(upstreamModel)
        || !isRecentRelease(upstreamModel.release_date, now, maxAgeDays)
        || !isNewerThanCuratedFamily(candidateId, curatedIds)
      ) {
        continue
      }

      const template = pickDraftTemplate(
        provider,
        candidateId,
        upstreamModel,
        remoteModels,
      )

      if (!template) {
        skipped.push({
          providerId: provider.id,
          id: candidateId,
          reason: 'no curated model with matching reasoning to copy from',
        })

        continue
      }

      candidates.push({
        providerId: provider.id,
        modelId: candidateId,
        name: toReportText(upstreamModel.name) || candidateId,
        releaseDate: upstreamModel.release_date,
        cost: upstreamModel.cost,
        templateId: template.id,
        template,
      })
    }
  }

  const newestCandidates = keepNewestOfEachFamily(candidates)

  newestCandidates.sort((first, second) => {
    if (first.releaseDate !== second.releaseDate) {
      return first.releaseDate < second.releaseDate ? 1 : -1
    }

    return first.modelId < second.modelId ? -1 : 1
  })

  for (const candidate of newestCandidates.slice(limit)) {
    skipped.push({
      providerId: candidate.providerId,
      id: candidate.modelId,
      reason: `over the limit of ${limit} drafts a run`,
    })
  }

  return { drafts: newestCandidates.slice(0, limit), skipped }
}

/**
 * Splices a new curated-model block in as the first entry of the provider's
 * `models` array. A new family is the newest model of its provider, and the
 * curated files are newest-first. Throws unless `  models: [` occurs exactly
 * once.
 */
export function insertCuratedEntryFirst(sourceText, entryText) {
  const lines = sourceText.split('\n')
  const matchingIndexes = []

  lines.forEach((line, index) => {
    if (line === '  models: [') {
      matchingIndexes.push(index)
    }
  })

  if (matchingIndexes.length !== 1) {
    throw new Error(
      `Expected one "  models: [" line, found ${matchingIndexes.length}.`,
    )
  }

  lines.splice(matchingIndexes[0] + 1, 0, entryText)

  return lines.join('\n')
}

function formatPrice(value) {
  return String(Number(value.toFixed(4)))
}

export function formatNewFamilyDraftsReport({ drafts, skipped }) {
  const lines = []

  if (drafts.length === 0) {
    lines.push('No new-family draft entries this run.')
  } else {
    lines.push(`Drafted ${drafts.length} new model entr${
      drafts.length === 1 ? 'y' : 'ies'
    }:`)
    lines.push(...drafts.map((draft) => {
      return `  - ${draft.providerId}/${draft.modelId} (${draft.name}, `
        + `released ${draft.releaseDate || 'unknown'}, `
        + `$${formatPrice(draft.cost.input)} / `
        + `$${formatPrice(draft.cost.output)} per 1M; tools and reasoning `
        + `copied from ${draft.templateId})`
    }))
  }

  if (skipped.length > 0) {
    lines.push('')
    lines.push('Not drafted (still in the unreviewed list):')
    lines.push(...skipped.map((entry) => {
      return `  - ${entry.providerId}/${entry.id} (${entry.reason})`
    }))
  }

  return lines.join('\n')
}
