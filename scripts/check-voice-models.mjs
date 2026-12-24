#!/usr/bin/env node

/**
 * Checks the hand-curated voice input (speech-to-text) catalog against the
 * upstream catalogs (BES-616): new models nobody has reviewed, curated
 * models a gateway no longer lists, price changes, retire dates, gateway
 * models a direct provider may serve itself (BES-611), and price checks
 * older than 90 days for the models no source prices. Retire dates also come
 * from the deprecation pages of the direct providers (BES-627). The pure logic
 * is in scripts/voice-models-drift.mjs and scripts/voice-deprecation-pages.mjs.
 *
 * Read only: it never edits the catalog. The twice-weekly workflow
 * .github/workflows/voice-models-drift-check.yml sends the report to Linear
 * through scripts/linear-alert.mjs.
 *
 * Each source gets three tries with a growing wait. A source that still
 * fails holds the review alert as it is (a partial report would close or
 * rewrite it), and only a source that fails two runs in a row raises the
 * failure alert. The run-to-run count lives in the VOICE_DRIFT_STATE file,
 * which the workflow keeps in the Actions cache.
 *
 * Environment:
 *   VOICE_DRIFT_REPORT     file for the Markdown report (empty when clean)
 *   VOICE_DRIFT_FAILURES   file for the sources that failed two runs in a row
 *   VOICE_DRIFT_STATE      JSON file with the failure count of each source,
 *                          read at the start and written at the end
 *   CLOUDFLARE_API_TOKEN   with CLOUDFLARE_ACCOUNT_ID, enables the Workers
 *   CLOUDFLARE_ACCOUNT_ID  AI check; without them it counts as failed
 *   GITHUB_OUTPUT          receives found, complete and source_alert
 *                          (true|false each)
 *
 * Usage:
 *   node scripts/check-voice-models.mjs
 *   node scripts/check-voice-models.mjs --imports-only
 *
 * `--imports-only` loads the curated catalogs and the reviewed ids and
 * fetches nothing: the pull request check that the cron will still run.
 */

/* eslint-disable no-console */

import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { registerHooks } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import {
  compareGatewayCatalog,
  findDirectProviderGaps,
  findRepeatedSourceFailures,
  findStalePriceChecks,
  formatSourceFailures,
  formatVoiceDriftMarkdown,
  hasFindings,
  LIVE_PRICE_SOURCES,
  nextSourceFailureState,
  readCloudflareModels,
  readModelsDevDirectModels,
  readOpenRouterModels,
  readVercelModels,
  selectModelsWithoutLivePrice,
} from './voice-models-drift.mjs'
import {
  compareDeprecationPage,
  DEPRECATION_PAGES,
} from './voice-deprecation-pages.mjs'

const FETCH_TIMEOUT_MS = 45_000
const RETRY_WAITS_MS = [5_000, 20_000]
const MAX_RETRY_AFTER_MS = 60_000
const OPENROUTER_URL
  = 'https://openrouter.ai/api/v1/models?output_modalities=transcription'
const VERCEL_URL = 'https://ai-gateway.vercel.sh/v1/models'
const MODELS_DEV_URL = 'https://models.dev/api.json'
const CLOUDFLARE_TASK = 'Automatic Speech Recognition'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('#shared/')) {
      const path = specifier.slice('#shared/'.length)

      return nextResolve(
        new URL(`../shared/${path}.ts`, import.meta.url).href,
        context,
      )
    }

    return nextResolve(specifier, context)
  },
})

const { GATEWAY_TRANSCRIPTION_MODELS } = await import(
  '../shared/utils/voice-input-gateway-models.ts'
)
const directProviders = await Promise.all(
  ['openai', 'google', 'xai', 'deepseek', 'qwen'].map(async (providerId) => {
    const module = await import(`../providers/${providerId}.ts`)

    return module.default
  }),
)
const reviewed = JSON.parse(readFileSync(
  new URL(
    '../providers/data/reviewed-uncurated-voice-models.json',
    import.meta.url,
  ),
  'utf8',
))
const curatedDirect = directProviders.flatMap((provider) => {
  return (provider.transcriptionModels ?? []).map((model) => {
    return { ...model, id: `${provider.id}/${model.id}` }
  })
})

if (process.argv.includes('--imports-only')) {
  const gatewayCount = Object.values(GATEWAY_TRANSCRIPTION_MODELS)
    .flat()
    .length

  if (curatedDirect.length === 0 || gatewayCount === 0) {
    console.error('The curated voice catalog loaded empty.')
    process.exit(1)
  }

  console.log(`Loaded ${curatedDirect.length} direct and ${gatewayCount} `
    + 'gateway voice models, and the reviewed ids.')
  process.exit(0)
}

const failedSources = []

function getRetryWait(response, attempt) {
  const retryAfter = Number(response?.headers.get('retry-after'))

  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter * 1000, MAX_RETRY_AFTER_MS)
  }

  return RETRY_WAITS_MS[attempt]
}

function isRetryable(response) {
  return !response || response.status === 429 || response.status >= 500
}

/**
 * Fetches a source with three tries: a 429, a 5xx, a timeout or a network
 * error waits and tries again; any other answer is final.
 */
async function fetchSource(sourceId, url, { headers = {}, read }) {
  let reason = ''

  for (let attempt = 0; attempt <= RETRY_WAITS_MS.length; attempt++) {
    let response = null

    try {
      response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })

      if (response.ok) {
        return await read(response)
      }

      reason = `HTTP ${response.status} ${response.statusText}`.trim()
    } catch (exception) {
      reason = exception.message
    }

    if (!isRetryable(response) || attempt === RETRY_WAITS_MS.length) {
      break
    }

    await wait(getRetryWait(response, attempt))
  }

  failedSources.push({ sourceId, reason })

  return null
}

function fetchJson(sourceId, url, headers) {
  return fetchSource(sourceId, url, {
    headers,
    read: response => response.json(),
  })
}

function fetchText(sourceId, url) {
  return fetchSource(sourceId, url, { read: response => response.text() })
}

async function fetchCloudflare() {
  const token = process.env.CLOUDFLARE_API_TOKEN
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID

  if (!token || !accountId) {
    failedSources.push({
      sourceId: 'cloudflare',
      reason: 'skipped: CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID not set',
    })

    return null
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}`
    + `/ai/models/search?task=${encodeURIComponent(CLOUDFLARE_TASK)}`
    + '&include_deprecated=true&per_page=100'

  return fetchJson('cloudflare', url, { Authorization: `Bearer ${token}` })
}

const [
  openRouterResponse,
  vercelResponse,
  modelsDevCatalog,
  cloudflare,
  deprecationPages,
] = await Promise.all([
  fetchJson('openrouter', OPENROUTER_URL),
  fetchJson('vercel', VERCEL_URL),
  fetchJson('modelsDev', MODELS_DEV_URL),
  fetchCloudflare(),
  Promise.all(Object.entries(DEPRECATION_PAGES).map(async (entry) => {
    const [sourceId, page] = entry

    return { sourceId, page, text: await fetchText(sourceId, page.url) }
  })),
])

const today = new Date().toISOString().slice(0, 10)
const gateways = {}

function readPreviousState(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}
const upstreamGatewayIds = []

if (openRouterResponse) {
  const upstream = readOpenRouterModels(openRouterResponse)

  upstreamGatewayIds.push(...upstream.map(model => model.id))
  gateways.openrouter = compareGatewayCatalog({
    curated: GATEWAY_TRANSCRIPTION_MODELS.openrouter,
    upstream,
    reviewed: reviewed.openrouter ?? {},
    today,
  })
}

if (vercelResponse) {
  const upstream = readVercelModels(vercelResponse)

  upstreamGatewayIds.push(...upstream.map(model => model.id))
  gateways.vercel = compareGatewayCatalog({
    curated: GATEWAY_TRANSCRIPTION_MODELS.vercel,
    upstream,
    reviewed: reviewed.vercel ?? {},
    today,
  })
}

if (cloudflare) {
  gateways.cloudflare = compareGatewayCatalog({
    curated: GATEWAY_TRANSCRIPTION_MODELS.cloudflare,
    upstream: readCloudflareModels(cloudflare),
    reviewed: reviewed.cloudflare ?? {},
    isChecked: LIVE_PRICE_SOURCES.cloudflare,
    today,
  })
}

if (modelsDevCatalog) {
  gateways.modelsDev = compareGatewayCatalog({
    curated: curatedDirect,
    upstream: readModelsDevDirectModels(modelsDevCatalog, directProviders),
    reviewed: reviewed.direct ?? {},
    isChecked: () => false,
    today,
  })
}

for (const { sourceId, page, text } of deprecationPages) {
  if (text === null) {
    continue
  }

  try {
    gateways[sourceId] = compareDeprecationPage(page, text, curatedDirect)
  } catch (exception) {
    failedSources.push({ sourceId, reason: exception.message })
  }
}

const report = {
  gateways,
  directGaps: findDirectProviderGaps({
    upstreamIds: upstreamGatewayIds,
    curatedDirectIds: new Set(curatedDirect.map(model => model.id)),
    reviewed: reviewed.direct ?? {},
  }),
  stalePriceChecks: findStalePriceChecks(
    selectModelsWithoutLivePrice({
      curatedDirect,
      gateways: GATEWAY_TRANSCRIPTION_MODELS,
      unpricedIds: new Set(Object.values(gateways).flatMap((result) => {
        return result.unpricedIds
      })),
    }),
    today,
  ),
}

const statePath = process.env.VOICE_DRIFT_STATE
const previousState = statePath && existsSync(statePath)
  ? readPreviousState(statePath)
  : null
const failureState = nextSourceFailureState(
  previousState,
  failedSources,
  today,
)
const repeatedFailures = findRepeatedSourceFailures(failureState)
const markdown = formatVoiceDriftMarkdown(report)
const found = hasFindings(report)
const complete = failedSources.length === 0

console.log(markdown || 'The voice model catalog matches every source.')

if (!complete) {
  console.log(`\nSources that did not answer:\n${
    formatSourceFailures(failedSources.map((failure) => {
      return { ...failure, ...failureState.sources[failure.sourceId] }
    }))
  }`)
}

if (process.env.VOICE_DRIFT_REPORT) {
  writeFileSync(process.env.VOICE_DRIFT_REPORT, markdown ? `${markdown}\n` : '')
}

if (process.env.VOICE_DRIFT_FAILURES) {
  const failures = formatSourceFailures(repeatedFailures)

  writeFileSync(
    process.env.VOICE_DRIFT_FAILURES,
    failures ? `${failures}\n` : '',
  )
}

if (statePath) {
  writeFileSync(statePath, `${JSON.stringify(failureState, null, 2)}\n`)
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, [
    `found=${found}`,
    `complete=${complete}`,
    `source_alert=${repeatedFailures.length > 0}`,
    '',
  ].join('\n'))
}
