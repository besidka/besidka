#!/usr/bin/env node

/**
 * Checks the hand-curated voice input (speech-to-text) catalog against the
 * upstream catalogs (BES-616): new models nobody has reviewed, curated
 * models a gateway no longer lists, price changes, retire dates, gateway
 * models a direct provider may serve itself (BES-611), and price checks
 * older than 90 days. The pure logic is in scripts/voice-models-drift.mjs.
 *
 * Read only: it never edits the catalog. The weekly workflow
 * .github/workflows/voice-models-drift-check.yml sends the report to Linear
 * through scripts/linear-alert.mjs.
 *
 * Environment:
 *   VOICE_DRIFT_REPORT     file for the Markdown report (empty when clean)
 *   CLOUDFLARE_API_TOKEN   with CLOUDFLARE_ACCOUNT_ID, enables the Workers
 *   CLOUDFLARE_ACCOUNT_ID  AI check; without them it is reported skipped
 *   GITHUB_OUTPUT          receives found=true|false
 *
 * Usage:
 *   node scripts/check-voice-models.mjs
 *
 * Exit code 1 only when no source answered.
 */

/* eslint-disable no-console */

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import {
  compareGatewayCatalog,
  findDirectProviderGaps,
  findStalePriceChecks,
  formatVoiceDriftMarkdown,
  hasFindings,
  readCloudflareModels,
  readModelsDevDirectModels,
  readOpenRouterModels,
  readVercelModels,
} from './voice-models-drift.mjs'

const FETCH_TIMEOUT_MS = 60_000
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

const failedSources = []

async function fetchJson(sourceId, url, headers = {}) {
  try {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      failedSources.push({
        sourceId,
        reason: `HTTP ${response.status} ${response.statusText}`.trim(),
      })

      return null
    }

    return await response.json()
  } catch (exception) {
    failedSources.push({ sourceId, reason: exception.message })

    return null
  }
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

  return fetchJson('cloudflare', url, { Authorization: `Bearer ${token}` })
}

const [openRouterResponse, vercelResponse, modelsDevCatalog, cloudflare]
  = await Promise.all([
    fetchJson('openrouter', OPENROUTER_URL),
    fetchJson('vercel', VERCEL_URL),
    fetchJson('modelsDev', MODELS_DEV_URL),
    fetchCloudflare(),
  ])

const curatedDirect = directProviders.flatMap((provider) => {
  return (provider.transcriptionModels ?? []).map((model) => {
    return { ...model, id: `${provider.id}/${model.id}` }
  })
})
const gateways = {}
const upstreamGatewayIds = []

if (openRouterResponse) {
  const upstream = readOpenRouterModels(openRouterResponse)

  upstreamGatewayIds.push(...upstream.map(model => model.id))
  gateways.openrouter = compareGatewayCatalog({
    curated: GATEWAY_TRANSCRIPTION_MODELS.openrouter,
    upstream,
    reviewed: reviewed.openrouter ?? {},
  })
}

if (vercelResponse) {
  const upstream = readVercelModels(vercelResponse)

  upstreamGatewayIds.push(...upstream.map(model => model.id))
  gateways.vercel = compareGatewayCatalog({
    curated: GATEWAY_TRANSCRIPTION_MODELS.vercel,
    upstream,
    reviewed: reviewed.vercel ?? {},
  })
}

if (cloudflare) {
  gateways.cloudflare = compareGatewayCatalog({
    curated: GATEWAY_TRANSCRIPTION_MODELS.cloudflare,
    upstream: readCloudflareModels(cloudflare),
    reviewed: reviewed.cloudflare ?? {},
    isChecked: id => id.startsWith('@cf/'),
  })
}

if (modelsDevCatalog) {
  gateways.modelsDev = compareGatewayCatalog({
    curated: curatedDirect,
    upstream: readModelsDevDirectModels(modelsDevCatalog, directProviders),
    reviewed: reviewed.direct ?? {},
    isChecked: () => false,
  })
}

const report = {
  gateways,
  directGaps: findDirectProviderGaps({
    upstreamIds: upstreamGatewayIds,
    curatedDirectIds: new Set(curatedDirect.map(model => model.id)),
    reviewed: reviewed.direct ?? {},
  }),
  stalePriceChecks: findStalePriceChecks(
    [
      ...curatedDirect,
      ...Object.values(GATEWAY_TRANSCRIPTION_MODELS).flat(),
    ],
    new Date().toISOString().slice(0, 10),
  ),
  failedSources,
}

const markdown = formatVoiceDriftMarkdown(report)
const found = hasFindings(report) || failedSources.length > 0

console.log(markdown || 'The voice model catalog matches every source.')

if (process.env.VOICE_DRIFT_REPORT) {
  writeFileSync(process.env.VOICE_DRIFT_REPORT, markdown ? `${markdown}\n` : '')
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `found=${found}\n`)
}

const answeredSources = [
  openRouterResponse,
  vercelResponse,
  modelsDevCatalog,
  cloudflare,
].filter(Boolean)

if (answeredSources.length === 0) {
  console.error('No voice model source answered.')
  process.exit(1)
}
