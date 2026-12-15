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
 * The curated id that shares the longest string prefix with `id` (at least
 * four characters), so a new upstream id such as `gemini-4-argon` points at
 * the curated model it most likely succeeds. A tie goes to the
 * lexicographically greatest id; no match gives `null`.
 */
export function findClosestCuratedId(id, curatedIds) {
  const minimumPrefixLength = 4
  let closestId = null
  let closestLength = 0

  for (const curatedId of curatedIds) {
    const prefixLength = commonPrefixLength(id, curatedId)

    if (prefixLength < minimumPrefixLength) {
      continue
    }

    const isLonger = prefixLength > closestLength
    const isGreaterTie = prefixLength === closestLength
      && curatedId > closestId

    if (isLonger || isGreaterTie) {
      closestId = curatedId
      closestLength = prefixLength
    }
  }

  return closestId
}

function commonPrefixLength(first, second) {
  const limit = Math.min(first.length, second.length)
  let length = 0

  while (length < limit && first[length] === second[length]) {
    length++
  }

  return length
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
 * it never mentions a GitHub user. A model with `cost` and
 * `closestCuratedId` also shows its price per million tokens and the curated
 * id it most likely succeeds.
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
