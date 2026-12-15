#!/usr/bin/env node

/**
 * Regenerates providers/data/models-dev-snapshot.json from models.dev, the
 * objective half of the model catalog: display name, description, release
 * date, context and output limits, modalities and per-million-token cost.
 * The curated
 * half — which tools, reasoning, research and image-generation capabilities
 * a model is offered with — stays hand-written in providers/anthropic.ts,
 * providers/google.ts, providers/openai.ts, providers/xai.ts,
 * providers/deepseek.ts, providers/moonshotai.ts and providers/qwen.ts and
 * is never touched here.
 *
 * The join only ever looks curated ids UP in models.dev; it never iterates
 * the remote catalog outward, so embedding, video, music, TTS and realtime
 * models that models.dev also lists can never leak into the app.
 *
 * This is a manual maintenance step, like `pnpm run db:generate`. The build
 * and the Cloudflare deploy stay offline: they read the committed snapshot.
 *
 * A curated id that models.dev no longer publishes is a hard failure rather
 * than a silent fallback to stale values — that is the whole point of
 * fetching. Retiring or renaming such a model is a deliberate edit to the
 * curated file (or to EXEMPT_IDS below).
 *
 * Usage:
 *   pnpm run models:fetch
 *   git diff providers/data/models-dev-snapshot.json
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  findDeprecatedCuratedModels,
  findReviewedListProblems,
  findUncuratedModels,
  findUnreviewedModels,
  formatDeprecatedCuratedModelsWarning,
  formatUncuratedModelsReport,
  formatUnreviewedModelsMarkdown,
} from './audit-curated-models.mjs'
import { fetchCatalog } from './models-dev-catalog.mjs'
import anthropic from '../providers/anthropic.ts'
import google from '../providers/google.ts'
import openai from '../providers/openai.ts'
import xai from '../providers/xai.ts'
import deepseek from '../providers/deepseek.ts'
import moonshotai from '../providers/moonshotai.ts'
import qwen from '../providers/qwen.ts'

const SNAPSHOT_PATH = fileURLToPath(
  new URL('../providers/data/models-dev-snapshot.json', import.meta.url),
)
const REVIEWED_LIST_PATH = fileURLToPath(
  new URL('../providers/data/reviewed-uncurated-models.json', import.meta.url),
)

// Ids knowingly absent or incomplete upstream; categories are documented
// under EXEMPT_IDS in docs/models-data-fetching.md.
const EXEMPT_IDS = [
  'o3-deep-research',
  'o4-mini-deep-research',
  'gemini-3-pro-preview',
  'grok-imagine-image-2.0',
  'grok-imagine-image',
  'gpt-image-2.5-sunburst',
  'gpt-image-2',
  'gpt-image-2.5-flare',
  'qwen3.7-flash',
  'qwen3.5-flash',
  'claude-sonnet-4-5',
  'gpt-5',
  'gpt-5-mini',
  'gpt-5-nano',
  'o3',
  'o4-mini',
  'gpt-4.1-nano',
  'o3-mini',
  'o1',
  'gpt-4-turbo',
  'gpt-4',
  'gpt-3.5-turbo',
  'grok-build-0.1',
  'qwen3.6-max-preview',
  'qwen3-235b-a22b',
  'qwen3-32b',
  'qwen3-14b',
  'qwen3-8b',
  'qwen-turbo',
  'qwq-plus',
  'qvq-max',
  'qwen3-next-80b-a3b-thinking',
  'qwen3-vl-235b-a22b',
  'qwen3-max',
  'qwen3-next-80b-a3b-instruct',
  'qwen3-coder-plus',
  'qwen3-coder-480b-a35b-instruct',
  'qwen3-coder-30b-a3b-instruct',
  'qwen-vl-max',
  'qwen-vl-plus',
  'qwen-mt-turbo',
  'qwen-omni-turbo',
  'qwen2-5-vl-72b-instruct',
  'qwen2-5-vl-7b-instruct',
  'qwen2-5-72b-instruct',
  'qwen2-5-32b-instruct',
  'qwen2-5-14b-instruct',
  'qwen2-5-7b-instruct',
]

const KNOWN_MODEL_STATUSES = ['deprecated', 'beta', 'alpha']

const curatedProviders = [
  anthropic,
  google,
  openai,
  xai,
  deepseek,
  moonshotai,
  qwen,
]

const catalog = await fetchCatalog()
const snapshot = {}
const missingIds = []
const incompleteIds = []

for (const provider of curatedProviders) {
  const modelsDevKey = provider.modelsDevKey ?? provider.id
  const remoteModels = catalog[modelsDevKey]?.models

  if (!remoteModels) {
    console.error(
      `models.dev has no "${modelsDevKey}" provider. Its top-level keys `
      + 'are provider ids; check whether it was renamed, or whether '
      + `"${provider.id}" needs a modelsDevKey override.`,
    )
    process.exit(1)
  }

  for (const model of provider.models) {
    if (EXEMPT_IDS.includes(model.id)) {
      continue
    }

    const remoteModel = remoteModels[model.id]

    if (!remoteModel) {
      missingIds.push(`${provider.id}/${model.id}`)

      continue
    }

    const entry = toSnapshotEntry(remoteModel)

    if (!entry) {
      incompleteIds.push(`${provider.id}/${model.id}`)

      continue
    }

    snapshot[model.id] = entry
  }
}

// Computed before the hard failures below, so the weekly drift check can
// report new upstream models even in a week when a curated id is missing.
const providerReports = curatedProviders.map((provider) => {
  const curatedIds = new Set(provider.models.map(model => model.id))
  const remoteModels = catalog[provider.modelsDevKey ?? provider.id].models

  return {
    providerId: provider.id,
    curatedIds,
    remoteModels,
  }
})

const reviewedList = JSON.parse(await readFile(REVIEWED_LIST_PATH, 'utf8'))
const reviewedListProblems = findReviewedListProblems(
  reviewedList,
  Object.fromEntries(providerReports.map(({ providerId, curatedIds }) => {
    return [providerId, curatedIds]
  })),
)

const unreviewedMarkdown = formatUnreviewedModelsMarkdown(
  providerReports.map(({ providerId, curatedIds, remoteModels }) => {
    const reviewedIds = new Set(
      Object.keys(reviewedList.providers?.[providerId] ?? {}),
    )

    return {
      providerId,
      models: findUnreviewedModels(
        findUncuratedModels(remoteModels, curatedIds),
        reviewedIds,
      ),
    }
  }),
)

if (process.env.UNREVIEWED_MODELS_REPORT) {
  await writeFile(process.env.UNREVIEWED_MODELS_REPORT, unreviewedMarkdown)
}

if (missingIds.length > 0) {
  console.error(
    `models.dev no longer lists ${missingIds.length} curated model(s):`,
  )
  console.error(missingIds.map(id => `  - ${id}`).join('\n'))
  console.error(
    'Remove or replace them in providers/*.ts, or add them to EXEMPT_IDS '
    + 'and curate their metadata by hand. Snapshot NOT written.',
  )
  process.exit(1)
}

if (incompleteIds.length > 0) {
  console.error(
    `models.dev is missing required fields for ${incompleteIds.length} `
    + 'curated model(s):',
  )
  console.error(incompleteIds.map(id => `  - ${id}`).join('\n'))
  console.error('Snapshot NOT written.')
  process.exit(1)
}

await mkdir(dirname(SNAPSHOT_PATH), { recursive: true })
await writeFile(SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`)

console.log(
  `Wrote ${Object.keys(snapshot).length} models to ${SNAPSHOT_PATH}`,
)
console.log(
  `Exempt (curated by hand): ${EXEMPT_IDS.join(', ')}`,
)

const deprecatedCuratedWarning = formatDeprecatedCuratedModelsWarning(
  providerReports.map(({ providerId, curatedIds, remoteModels }) => {
    return {
      providerId,
      models: findDeprecatedCuratedModels(remoteModels, curatedIds),
    }
  }),
)

if (deprecatedCuratedWarning) {
  console.log()
  console.log(deprecatedCuratedWarning)
}

console.log()
console.log(formatUncuratedModelsReport(
  providerReports.map(({ providerId, curatedIds, remoteModels }) => {
    return {
      providerId,
      models: findUncuratedModels(remoteModels, curatedIds),
    }
  }),
))

if (reviewedListProblems.length > 0) {
  console.log()
  console.log('Problems in providers/data/reviewed-uncurated-models.json:')
  console.log(reviewedListProblems.map(problem => `  - ${problem}`).join('\n'))
}

console.log()
console.log(
  unreviewedMarkdown
    ? 'New upstream models nobody has reviewed yet (curate them in '
    + 'providers/*.ts or list them in '
    + 'providers/data/reviewed-uncurated-models.json):\n\n'
    + unreviewedMarkdown
    : 'Every uncurated models.dev id has been reviewed.',
)

function toSnapshotEntry(model) {
  const hasRequiredFields = typeof model.name === 'string'
    && typeof model.description === 'string'
    && typeof model.limit?.context === 'number'
    && typeof model.limit?.output === 'number'
    && Array.isArray(model.modalities?.input)
    && Array.isArray(model.modalities?.output)
    && typeof model.cost?.input === 'number'
    && typeof model.cost?.output === 'number'

  if (!hasRequiredFields) {
    return null
  }

  const entry = {
    name: model.name,
    description: model.description,
    ...(typeof model.release_date === 'string'
      ? { releaseDate: model.release_date }
      : {}),
    ...(KNOWN_MODEL_STATUSES.includes(model.status)
      ? { status: model.status }
      : {}),
    ...(typeof model.tool_call === 'boolean'
      ? { toolCall: model.tool_call }
      : {}),
    limit: {
      context: model.limit.context,
      output: model.limit.output,
    },
    modalities: {
      input: model.modalities.input,
      output: model.modalities.output,
    },
    cost: {
      input: model.cost.input,
      output: model.cost.output,
      ...(typeof model.cost.cache_read === 'number'
        ? { cacheRead: model.cost.cache_read }
        : {}),
      ...(typeof model.cost.cache_write === 'number'
        ? { cacheWrite: model.cost.cache_write }
        : {}),
    },
  }

  if (Array.isArray(model.cost.tiers) && model.cost.tiers.length > 0) {
    entry.tieredPricing = true
  }

  return entry
}
