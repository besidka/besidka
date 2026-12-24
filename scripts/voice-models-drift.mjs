/**
 * Pure logic behind scripts/check-voice-models.mjs (BES-616): compares the
 * hand-curated voice input (speech-to-text) catalog with what the upstream
 * catalogs list today, and renders one Markdown report. No network calls or
 * file writes here, so it can be unit tested directly.
 *
 * Sources and what each one can tell:
 * - OpenRouter `GET /api/v1/models?output_modalities=transcription`: ids,
 *   prices in mixed units, `expiration_date`.
 * - Vercel AI Gateway `GET /v1/models` (`type: transcription`): ids,
 *   prices per second or per audio token, `deprecated_at`.
 * - Cloudflare Workers AI model search (task "Automatic Speech
 *   Recognition"): `@cf` ids and prices per audio minute.
 * - models.dev: speech-to-text ids of the direct providers.
 * - The deprecation pages of the direct providers: shutdown dates
 *   (scripts/voice-deprecation-pages.mjs).
 *
 * No source states the languages a model knows, so languages stay curated
 * by hand. Direct provider prices have no keyless API either, and neither
 * do the Cloudflare partner models: they are covered by the price check
 * age instead. A model whose price a source compares on every run is never
 * reported for its age.
 */

export const PRICE_TOLERANCE = 0.01
export const PRICE_CHECK_MAX_AGE_DAYS = 90

/**
 * Gateway id prefixes of models that a direct provider may serve itself
 * (BES-611: a direct provider lists every model of its own that a gateway
 * lists, if its API serves it).
 */
export const DIRECT_PROVIDER_PREFIXES = {
  'openai': 'openai',
  'google': 'google',
  'x-ai': 'xai',
  'xai': 'xai',
  'spacexai': 'xai',
  'qwen': 'qwen',
  'alibaba': 'qwen',
  'deepseek': 'deepseek',
}

/**
 * Which curated gateway models a source compares on every run, price
 * included. Cloudflare's model search lists only `@cf` models, so its
 * partner models (xAI, ElevenLabs, AssemblyAI) are curated by hand.
 */
export const LIVE_PRICE_SOURCES = {
  openrouter: () => true,
  vercel: () => true,
  cloudflare: id => id.startsWith('@cf/'),
}

/**
 * A source that fails this many runs in a row raises the failure alert.
 * One failed run (a 429, a timeout) only holds the review alert as it is.
 */
export const SOURCE_FAILURE_ALERT_RUNS = 2

const SOURCE_TITLES = {
  openrouter: 'OpenRouter',
  vercel: 'Vercel AI Gateway',
  cloudflare: 'Cloudflare Workers AI',
  modelsDev: 'models.dev (direct providers)',
  openaiPage: 'OpenAI deprecations page',
  googlePage: 'Gemini API deprecations page',
  xaiPage: 'xAI release notes',
  deepseekPage: 'DeepSeek change log',
  qwenPage: 'Alibaba Cloud Model Studio retirement page',
}

function toNumber(value) {
  if (value === undefined || value === null || value === '') {
    return null
  }

  const number = Number(value)

  return Number.isFinite(number) ? number : null
}

function roundPrice(value) {
  return Number(value.toPrecision(6))
}

function minutePrice(perMinute) {
  return { unit: 'minute', perMinute: roundPrice(perMinute) }
}

function tokensPrice(inputPerToken, outputPerToken) {
  return {
    unit: 'tokens',
    audioInputPerMillion: roundPrice(inputPerToken * 1_000_000),
    textOutputPerMillion: roundPrice(outputPerToken * 1_000_000),
  }
}

/**
 * OpenRouter mixes units in `pricing.prompt`: per audio token when the
 * model also bills output tokens, per hour for prices of a cent or more
 * (Microsoft), and per second otherwise.
 */
export function normalizeOpenRouterPrice(pricing) {
  const prompt = toNumber(pricing?.prompt)
  const completion = toNumber(pricing?.completion)

  if (prompt === null) {
    return null
  }

  if (completion !== null && completion > 0) {
    return tokensPrice(prompt, completion)
  }

  if (prompt >= 0.01) {
    return minutePrice(prompt / 60)
  }

  return minutePrice(prompt * 60)
}

export function normalizeVercelPrice(pricing) {
  const perSecond = toNumber(pricing?.transcription_duration_cost_per_second)

  if (perSecond !== null) {
    return minutePrice(perSecond * 60)
  }

  const audioInput = toNumber(pricing?.audio_input_token_cost)
  const output = toNumber(pricing?.output)

  if (audioInput !== null && output !== null) {
    return tokensPrice(audioInput, output)
  }

  return null
}

export function normalizeCloudflarePrice(properties) {
  const priceProperty = (properties ?? []).find((property) => {
    return property?.property_id === 'price'
  })
  const prices = Array.isArray(priceProperty?.value) ? priceProperty.value : []
  const perMinute = prices.find((price) => {
    return price?.unit === 'per audio minute'
  })

  if (!perMinute || toNumber(perMinute.price) === null) {
    return null
  }

  return minutePrice(Number(perMinute.price))
}

function unixToDate(seconds) {
  const number = toNumber(seconds)

  if (number === null) {
    return null
  }

  return new Date(number * 1000).toISOString().slice(0, 10)
}

/**
 * Turns the OpenRouter catalog into `{ id, name, releaseDate, retireDate,
 * price }` entries. `:free` and `:batch` variants are skipped: Besidka
 * calls the base id.
 */
export function readOpenRouterModels(response) {
  return (response?.data ?? [])
    .filter((model) => {
      return typeof model?.id === 'string' && !model.id.includes(':')
    })
    .map((model) => {
      return {
        id: model.id,
        name: model.name ?? model.id,
        releaseDate: unixToDate(model.created),
        retireDate: model.expiration_date ?? null,
        price: normalizeOpenRouterPrice(model.pricing),
      }
    })
}

/**
 * Vercel lists every model type in one catalog. A transcription model with
 * no price at all is a realtime-only (websocket) model, which Besidka does
 * not use, so it is skipped. `deprecated_at` (milliseconds) is the day the
 * model shuts down: it matches the providers' own shutdown dates.
 */
export function readVercelModels(response) {
  return (response?.data ?? [])
    .filter((model) => {
      return model?.type === 'transcription'
        && Object.keys(model.pricing ?? {}).length > 0
    })
    .map((model) => {
      return {
        id: model.id,
        name: model.name ?? model.id,
        releaseDate: unixToDate(model.released),
        retireDate: model.deprecated_at
          ? unixToDate(model.deprecated_at / 1000)
          : null,
        price: normalizeVercelPrice(model.pricing),
      }
    })
}

export function readCloudflareModels(response) {
  return (response?.result ?? [])
    .filter((model) => {
      return typeof model?.name === 'string'
    })
    .map((model) => {
      const deprecation = (model.properties ?? []).find((property) => {
        return /deprecat/i.test(property?.property_id ?? '')
      })

      return {
        id: model.name,
        name: model.name,
        releaseDate: null,
        retireDate: typeof deprecation?.value === 'string'
          ? deprecation.value
          : null,
        price: normalizeCloudflarePrice(model.properties),
      }
    })
}

function isSpeechToText(model) {
  const input = model?.modalities?.input ?? []
  const output = model?.modalities?.output ?? []

  if (output.length !== 1 || output[0] !== 'text') {
    return false
  }

  if (!input.includes('audio')) {
    return false
  }

  return input.length === 1
    || /transcri|asr|stt|whisper|speech/i.test(model.id ?? '')
}

/**
 * Speech-to-text ids that models.dev lists under the direct providers'
 * own keys, as `<provider>/<id>` so they share one namespace with the
 * gateway prefixes in the report.
 */
export function readModelsDevDirectModels(catalog, providers) {
  const models = []

  for (const provider of providers) {
    const remoteModels = catalog?.[provider.modelsDevKey ?? provider.id]?.models

    for (const [id, model] of Object.entries(remoteModels ?? {})) {
      if (!isSpeechToText({ ...model, id })) {
        continue
      }

      models.push({
        id: `${provider.id}/${id}`,
        name: model.name ?? id,
        releaseDate: model.release_date ?? null,
        retireDate: null,
        price: null,
      })
    }
  }

  return models
}

function relativeDifference(curated, upstream) {
  if (curated === upstream) {
    return 0
  }

  if (curated === 0 || upstream === 0) {
    return Infinity
  }

  return Math.abs(upstream - curated) / curated
}

/**
 * Compares a curated `VoiceInputPrice` with a normalized upstream price.
 * Returns a short description of the change, or null when they match
 * within PRICE_TOLERANCE.
 */
export function describePriceChange(curatedPrice, upstreamPrice) {
  if (!curatedPrice || !upstreamPrice) {
    return null
  }

  if (curatedPrice.unit !== upstreamPrice.unit) {
    return `unit changed from ${curatedPrice.unit} to ${upstreamPrice.unit}`
  }

  if (curatedPrice.unit === 'minute') {
    const difference = relativeDifference(
      curatedPrice.perMinute,
      upstreamPrice.perMinute,
    )

    return difference > PRICE_TOLERANCE
      ? `$${curatedPrice.perMinute} -> $${upstreamPrice.perMinute} / minute`
      : null
  }

  const changes = []

  for (const key of ['audioInputPerMillion', 'textOutputPerMillion']) {
    const difference = relativeDifference(curatedPrice[key], upstreamPrice[key])

    if (difference > PRICE_TOLERANCE) {
      changes.push(`${key} $${curatedPrice[key]} -> $${upstreamPrice[key]}`)
    }
  }

  return changes.length > 0 ? changes.join(', ') : null
}

function byId(first, second) {
  return first.id < second.id ? -1 : first.id > second.id ? 1 : 0
}

function daysBetween(fromDate, toDate) {
  const from = Date.parse(fromDate)
  const to = Date.parse(toDate)

  if (Number.isNaN(from) || Number.isNaN(to)) {
    return null
  }

  return Math.floor((to - from) / 86_400_000)
}

/**
 * Compares one gateway's curated models with its upstream list.
 *
 * @param {object} input
 * @param {Array<{ id: string, price: object }>} input.curated
 * @param {Array<object>} input.upstream entries from a read*Models function
 * @param {Record<string, string>} input.reviewed reviewed id -> reason
 * @param {(id: string) => boolean} [input.isChecked] curated ids this
 *   source can see; the rest are never reported missing
 * @param {string} [input.today] YYYY-MM-DD; an upstream model that retired
 *   before it is never reported as new
 * @returns also `unpricedIds`: curated ids the source lists without a
 *   price, which are not a finding but need the price check age instead
 */
export function compareGatewayCatalog({
  curated,
  upstream,
  reviewed,
  isChecked = () => true,
  today = new Date().toISOString().slice(0, 10),
}) {
  const upstreamById = new Map(upstream.map(model => [model.id, model]))
  const curatedIds = new Set(curated.map(model => model.id))
  const newModels = upstream.filter((model) => {
    const hasRetired = Boolean(model.retireDate) && model.retireDate < today

    return !curatedIds.has(model.id)
      && !(model.id in reviewed)
      && !hasRetired
  })
  const missingModels = []
  const priceChanges = []
  const retiring = []
  const unpricedIds = []

  for (const model of curated) {
    if (!isChecked(model.id)) {
      continue
    }

    const upstreamModel = upstreamById.get(model.id)

    if (!upstreamModel) {
      missingModels.push({ id: model.id, name: model.name })

      continue
    }

    if (!upstreamModel.price) {
      unpricedIds.push(model.id)
    }

    const change = describePriceChange(model.price, upstreamModel.price)

    if (change) {
      priceChanges.push({ id: model.id, change })
    }

    const { retireDate } = upstreamModel

    if (retireDate && model.retiredAt !== retireDate) {
      retiring.push({ id: model.id, retireDate })
    }
  }

  const staleReviewedIds = Object.keys(reviewed).filter((id) => {
    return curatedIds.has(id)
  })

  return {
    newModels: newModels.sort(byId),
    missingModels: missingModels.sort(byId),
    priceChanges: priceChanges.sort(byId),
    retiring: retiring.sort(byId),
    staleReviewedIds: staleReviewedIds.sort(),
    unpricedIds: unpricedIds.sort(),
  }
}

/**
 * Gateway or models.dev ids of a direct provider's own models that the
 * direct provider does not curate (BES-611).
 */
export function findDirectProviderGaps({
  upstreamIds,
  curatedDirectIds,
  reviewed,
}) {
  const gaps = new Map()

  for (const upstreamId of upstreamIds) {
    const [prefix, ...rest] = upstreamId.split('/')
    const providerId = DIRECT_PROVIDER_PREFIXES[prefix]
    const modelId = rest.join('/')

    if (!providerId || !modelId) {
      continue
    }

    const directId = `${providerId}/${modelId}`

    if (curatedDirectIds.has(directId) || directId in reviewed) {
      continue
    }

    const sources = gaps.get(directId) ?? new Set()

    sources.add(upstreamId)
    gaps.set(directId, sources)
  }

  return [...gaps]
    .map(([id, sources]) => {
      return { id, sources: [...sources].sort() }
    })
    .sort(byId)
}

/**
 * The curated models whose price no source compares: every direct model,
 * the gateway models outside `LIVE_PRICE_SOURCES`, and the ones a source
 * lists without a price (`unpricedIds`, such as `@cf/openai/whisper`).
 * Only these get the price check age reminder.
 */
export function selectModelsWithoutLivePrice({
  curatedDirect,
  gateways,
  unpricedIds = new Set(),
}) {
  const gatewayModels = Object.entries(gateways).flatMap(([sourceId, list]) => {
    const isLive = LIVE_PRICE_SOURCES[sourceId] ?? (() => false)

    return list.filter((model) => {
      return !isLive(model.id) || unpricedIds.has(model.id)
    })
  })

  return [...curatedDirect, ...gatewayModels]
}

export function findStalePriceChecks(models, today) {
  return [...models]
    .sort(byId)
    .map((model) => {
      return {
        id: model.id,
        priceCheckedAt: model.priceCheckedAt,
        age: daysBetween(model.priceCheckedAt, today),
      }
    })
    .filter((model) => {
      return model.age === null || model.age > PRICE_CHECK_MAX_AGE_DAYS
    })
}

export function hasFindings(report) {
  const gatewayFindings = Object.values(report.gateways).some((result) => {
    return result.newModels.length > 0
      || result.missingModels.length > 0
      || result.priceChanges.length > 0
      || result.retiring.length > 0
      || result.staleReviewedIds.length > 0
  })

  return gatewayFindings
    || report.directGaps.length > 0
    || report.stalePriceChecks.length > 0
}

/**
 * Upstream names land in a public GitHub issue through the Linear sync, so
 * every character Markdown or GitHub could turn into a link, an image, a
 * mention or a heading is escaped.
 */
export function escapeName(name) {
  return String(name)
    .replace(/[\\`*_[\]()!#<>|~]/g, character => `\\${character}`)
    .replaceAll('@', '&#64;')
}

/**
 * An id inside a code span; an id that holds a backtick gets a longer
 * fence, so it cannot close the span early.
 */
export function codeSpan(id) {
  const text = String(id)
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => {
    return run.length
  }))
  const fence = '`'.repeat(longestRun + 1)
  const padding = longestRun > 0 ? ' ' : ''

  return `${fence}${padding}${text}${padding}${fence}`
}

function pushSection(lines, title, items) {
  if (items.length === 0) {
    return
  }

  lines.push(`**${title}**`, '', ...items, '')
}

/**
 * Renders the report as Markdown. Empty when nothing needs a human and
 * every source answered.
 */
export function formatVoiceDriftMarkdown(report) {
  const lines = []

  for (const [sourceId, result] of Object.entries(report.gateways)) {
    const sectionLines = []

    pushSection(sectionLines, 'New models nobody has reviewed', result.newModels
      .map((model) => {
        const retire = model.retireDate
          ? `, retires ${model.retireDate}`
          : ''

        return `- ${codeSpan(model.id)} (${escapeName(model.name)}, released `
          + `${model.releaseDate ?? 'unknown'}${retire})`
      }))
    pushSection(
      sectionLines,
      'Curated models the source no longer lists',
      result.missingModels.map((model) => {
        return `- ${codeSpan(model.id)} (${escapeName(model.name)})`
      }),
    )
    pushSection(sectionLines, 'Price changes', result.priceChanges
      .map((entry) => {
        return `- ${codeSpan(entry.id)}: ${entry.change}`
      }))
    pushSection(sectionLines, 'Retire dates', result.retiring
      .map((entry) => {
        return `- ${codeSpan(entry.id)} retires ${entry.retireDate}`
      }))
    pushSection(
      sectionLines,
      'Reviewed ids that are curated now (remove them from the JSON)',
      result.staleReviewedIds.map(id => `- ${codeSpan(id)}`),
    )

    if (sectionLines.length > 0) {
      lines.push(`### ${SOURCE_TITLES[sourceId] ?? sourceId}`, '')
      lines.push(...sectionLines)
    }
  }

  if (report.directGaps.length > 0) {
    lines.push('### Direct providers', '')
    pushSection(
      lines,
      'Models a gateway lists that the direct provider does not offer here',
      report.directGaps.map((gap) => {
        return `- ${codeSpan(gap.id)} (seen as ${
          gap.sources.map(source => codeSpan(source)).join(', ')
        })`
      }),
    )
  }

  if (report.stalePriceChecks.length > 0) {
    lines.push('### Price checks older than '
      + `${PRICE_CHECK_MAX_AGE_DAYS} days`, '')
    lines.push(...report.stalePriceChecks.map((model) => {
      return `- ${codeSpan(model.id)} (checked ${model.priceCheckedAt ?? 'never'})`
    }), '')
  }

  return lines.join('\n').trim()
}

/**
 * Counts, per source, how many runs in a row it failed, from the state the
 * previous run saved. A source that answered drops out.
 *
 * @param {{ sources?: Record<string, { runs: number, since: string }> }}
 *   previous state of the previous run, or null
 * @param {Array<{ sourceId: string, reason: string }>} failedSources
 * @param {string} today YYYY-MM-DD
 */
export function nextSourceFailureState(previous, failedSources, today) {
  const sources = {}

  for (const failure of failedSources) {
    const before = previous?.sources?.[failure.sourceId]

    sources[failure.sourceId] = {
      runs: (before?.runs ?? 0) + 1,
      since: before?.since ?? today,
      reason: failure.reason,
    }
  }

  return { sources }
}

export function findRepeatedSourceFailures(
  state,
  minimumRuns = SOURCE_FAILURE_ALERT_RUNS,
) {
  return Object.entries(state.sources)
    .filter(([, failure]) => failure.runs >= minimumRuns)
    .map(([sourceId, failure]) => ({ sourceId, ...failure }))
    .sort((first, second) => first.sourceId.localeCompare(second.sourceId))
}

/**
 * Lists failed sources for the job summary or the failure alert. Holds no
 * run URL or run count, so the alert body stays the same while the same
 * sources keep failing.
 */
export function formatSourceFailures(failures) {
  return failures.map((failure) => {
    const title = SOURCE_TITLES[failure.sourceId] ?? failure.sourceId
    const streak = failure.since ? ` (failing since ${failure.since})` : ''

    return `- ${title}: ${escapeName(failure.reason)}${streak}`
  }).join('\n')
}
