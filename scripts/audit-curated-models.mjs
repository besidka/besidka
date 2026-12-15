/**
 * Pure diff logic behind the "uncurated models" report printed by
 * scripts/fetch-models-metadata.mjs. Kept in its own module (no top-level
 * network calls or file writes) so it can be unit tested directly instead
 * of through the fetch script, which fetches models.dev and writes the
 * snapshot as a side effect of being imported.
 */

export function findUncuratedModels(remoteModels, curatedIds) {
  return Object.entries(remoteModels)
    .filter(([id]) => !curatedIds.has(id))
    .map(([id, model]) => {
      const hasCost = typeof model.cost?.input === 'number'
        && typeof model.cost?.output === 'number'

      return {
        id,
        name: model.name,
        releaseDate: model.release_date,
        ...(hasCost
          ? { cost: { input: model.cost.input, output: model.cost.output } }
          : {}),
      }
    })
    .sort((a, b) => {
      if (!a.releaseDate) {
        return 1
      }

      if (!b.releaseDate) {
        return -1
      }

      return b.releaseDate.localeCompare(a.releaseDate)
    })
}

/**
 * The curated id a new upstream id most likely succeeds, or `null` for a new
 * family. Ids are split into tokens on `-` and `.`, and the family is the
 * shared prefix counted in whole tokens: `gemini-4-hydrogen` and
 * `gemini-4-argon` share `gemini`, `4`. A brand alone is no family, so two
 * shared tokens are needed (`claude-fable-5-2` has no match among
 * `claude-opus-*`). A first token with a version digit (`qwen3`, `o3`) is
 * brand and version in one and is a family by itself, while a different
 * first token (`qwen4` against `qwen3`) shares nothing: `qwen4-max` is a new
 * family. Among the candidates the best one shares the last token (`max`,
 * `flash`, `pro`), then has the longest shared token prefix, then the
 * lexicographically greatest id.
 */
export function findClosestCuratedId(id, curatedIds) {
  const idTokens = tokenizeModelId(id)
  const lastToken = idTokens.at(-1)
  const minimumSharedTokens = /\d/.test(idTokens[0]) ? 1 : 2
  let closest = null

  for (const curatedId of curatedIds) {
    const curatedTokens = tokenizeModelId(curatedId)
    const sharedTokens = commonTokenPrefixLength(idTokens, curatedTokens)

    if (sharedTokens < minimumSharedTokens) {
      continue
    }

    const candidate = {
      curatedId,
      sharesLastToken: curatedTokens.at(-1) === lastToken,
      sharedTokens,
    }

    if (closest === null || isCloserCandidate(candidate, closest)) {
      closest = candidate
    }
  }

  return closest?.curatedId ?? null
}

function tokenizeModelId(id) {
  return id.split(/[-.]/)
}

function commonTokenPrefixLength(first, second) {
  const limit = Math.min(first.length, second.length)
  let length = 0

  while (length < limit && first[length] === second[length]) {
    length++
  }

  return length
}

function isCloserCandidate(candidate, current) {
  if (candidate.sharesLastToken !== current.sharesLastToken) {
    return candidate.sharesLastToken
  }

  if (candidate.sharedTokens !== current.sharedTokens) {
    return candidate.sharedTokens > current.sharedTokens
  }

  return candidate.curatedId > current.curatedId
}

function formatPrice(value) {
  return String(Number(value.toFixed(4)))
}

export function formatUncuratedModelsReport(providerReports) {
  const lines = [
    'Models available on models.dev but not curated (informational, not a '
    + 'failure — review and add to providers/*.ts if relevant):',
  ]

  for (const { providerId, models } of providerReports) {
    lines.push(`  ${providerId} (${models.length} not curated):`)
    lines.push(...models.map((model) => {
      return `    - ${model.id} (${model.name}, released ${model.releaseDate})`
    }))
  }

  return lines.join('\n')
}

export function findDeprecatedCuratedModels(remoteModels, curatedIds) {
  return Object.entries(remoteModels)
    .filter(([id, model]) => {
      return curatedIds.has(id) && model.status === 'deprecated'
    })
    .map(([id, model]) => {
      return { id, name: model.name }
    })
}

/**
 * Unlike `formatUncuratedModelsReport()`, this returns `null` when there is
 * nothing to warn about, so the caller can skip printing an empty section —
 * a currently-curated model going deprecated upstream is rare enough that
 * silence is the common case.
 */
export function formatDeprecatedCuratedModelsWarning(providerReports) {
  const deprecatedModels = providerReports.flatMap(({ providerId, models }) => {
    return models.map(model => ({ providerId, ...model }))
  })

  if (deprecatedModels.length === 0) {
    return null
  }

  const lines = [
    '⚠ DEPRECATED: curated model(s) below are flagged deprecated on '
    + 'models.dev right now — review whether to swap or retire them in '
    + 'providers/*.ts:',
  ]

  lines.push(...deprecatedModels.map((model) => {
    return `  - ${model.providerId}/${model.id} (${model.name})`
  }))

  return lines.join('\n')
}

/**
 * Uncurated ids that no human has reviewed yet: everything
 * `findUncuratedModels()` returns minus the ids listed for this provider in
 * `providers/data/reviewed-uncurated-models.json`. The weekly drift check
 * reports these in a tracking issue and in the refresh PR, so a new
 * upstream model can never sit unnoticed in a job summary.
 */
export function findUnreviewedModels(uncuratedModels, reviewedIds) {
  return uncuratedModels.filter((model) => {
    return !reviewedIds.has(model.id)
  })
}

/**
 * Markdown for the tracking issue and the refresh PR. Returns an empty
 * string when every uncurated id was reviewed, so the workflow can test the
 * file for content. An `@` in a models.dev name is written as `&#64;`, so
 * it never mentions a GitHub user. A model with `cost` also shows its price
 * per million tokens. A `closestCuratedId` shows the curated id it most
 * likely succeeds; `null` (no curated id shares a family) shows
 * `new family`, and a missing value shows nothing.
 */
export function formatUnreviewedModelsMarkdown(providerReports) {
  const reports = providerReports.filter(({ models }) => {
    return models.length > 0
  })

  if (reports.length === 0) {
    return ''
  }

  const lines = []

  for (const { providerId, models } of reports) {
    lines.push(`### ${providerId}`, '')
    lines.push(...models.map((model) => {
      const name = String(model.name ?? model.id).replaceAll('@', '&#64;')

      const details = [
        name,
        `released ${model.releaseDate ?? 'unknown'}`,
      ]

      if (model.cost) {
        details.push(
          `$${formatPrice(model.cost.input)} / `
          + `$${formatPrice(model.cost.output)} per 1M`,
        )
      }

      if (model.closestCuratedId) {
        details.push(`closest curated: \`${model.closestCuratedId}\``)
      } else if (model.closestCuratedId === null) {
        details.push('new family')
      }

      return `- \`${model.id}\` (${details.join(', ')})`
    }))
    lines.push('')
  }

  return lines.join('\n')
}

/**
 * Problems in the reviewed list itself: an unknown provider, an empty
 * reason, or an id that is curated now (a stale entry would hide nothing,
 * but it misstates the decision). Returns human-readable lines.
 */
export function findReviewedListProblems(reviewedList, curatedIdsByProvider) {
  const problems = []

  for (
    const [providerId, entries] of Object.entries(reviewedList.providers ?? {})
  ) {
    const curatedIds = curatedIdsByProvider[providerId]

    if (!curatedIds) {
      problems.push(`unknown provider "${providerId}"`)

      continue
    }

    for (const [id, reason] of Object.entries(entries)) {
      if (typeof reason !== 'string' || reason.trim() === '') {
        problems.push(`${providerId}/${id} has no reason`)
      }

      if (curatedIds.has(id)) {
        problems.push(`${providerId}/${id} is curated in providers/*.ts`)
      }
    }
  }

  return problems
}
