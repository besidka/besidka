#!/usr/bin/env node

/**
 * Adds draft curated entries for new upstream models that the same-family
 * successor detector cannot propose (a new family, a new price tier, a
 * family whose template needs a human), so the weekly refresh PR carries a
 * ready-made starting point instead of only a list of ids (BES-623). See
 * scripts/detect-new-family-models.mjs for the rules and
 * docs/models-data-fetching.md for the review flow.
 *
 * Wired into models-drift-check.yml after the successor commit. The
 * workflow refetches the snapshot, validates the catalog and drops every
 * draft if anything fails; a kept draft turns the refresh PR into a draft
 * PR, so nothing is curated before a human reviews it. This script never
 * commits, pushes or merges.
 *
 * Usage:
 *   node scripts/propose-new-family-drafts.mjs
 *   node scripts/propose-new-family-drafts.mjs --dry-run
 */

import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fetchCatalog } from './models-dev-catalog.mjs'
import {
  findSuccessorProposals,
  insertAuditedCannotDisableEntry,
  insertPinnedSpecEntry,
  renderCuratedEntry,
} from './detect-model-successors.mjs'
import {
  findNewFamilyDrafts,
  formatNewFamilyDraftsReport,
  insertCuratedEntryFirst,
} from './detect-new-family-models.mjs'
import anthropic from '../providers/anthropic.ts'
import google from '../providers/google.ts'
import openai from '../providers/openai.ts'
import xai from '../providers/xai.ts'
import deepseek from '../providers/deepseek.ts'
import moonshotai from '../providers/moonshotai.ts'

const isDryRun = process.argv.includes('--dry-run')
const providers = [anthropic, google, openai, xai, deepseek, moonshotai]
const reasoningSpecPath = fileURLToPath(
  new URL(
    '../tests/unit/providers/reasoning-control-state.spec.ts',
    import.meta.url,
  ),
)
const reviewedList = JSON.parse(readFileSync(
  new URL('../providers/data/reviewed-uncurated-models.json', import.meta.url),
  'utf-8',
))

const catalog = await fetchCatalog()
const successorResult = findSuccessorProposals({ providers, catalog })
const excludedIds = new Set([
  ...successorResult.proposals.map(proposal => proposal.modelId),
  ...successorResult.declinedSkips.map(skip => skip.id),
])
const result = findNewFamilyDrafts({
  providers,
  catalog,
  reviewedList,
  excludedIds,
})
const report = formatNewFamilyDraftsReport(result)

console.log(report)

if (!isDryRun && result.drafts.length > 0) {
  applyDrafts(result.drafts)
}

writeGithubOutput(result.drafts)
writeRunnerTempLog(report)

/**
 * Applies the oldest draft first: each one goes in as the first entry, so
 * the newest ends up on top of its newest-first provider file.
 */
function applyDrafts(drafts) {
  const sourcesByPath = new Map()

  for (const draft of [...drafts].reverse()) {
    const providerPath = fileURLToPath(
      new URL(`../providers/${draft.providerId}.ts`, import.meta.url),
    )
    const specPath = fileURLToPath(
      new URL(
        `../tests/unit/providers/${draft.providerId}.spec.ts`,
        import.meta.url,
      ),
    )
    const providerSource = sourcesByPath.get(providerPath)
      ?? readFileSync(providerPath, 'utf-8')
    const entryText = renderCuratedEntry({
      id: draft.modelId,
      template: draft.template,
    })

    try {
      sourcesByPath.set(
        providerPath,
        insertCuratedEntryFirst(providerSource, entryText),
      )

      if (existsSync(specPath)) {
        const specSource = sourcesByPath.get(specPath)
          ?? readFileSync(specPath, 'utf-8')

        sourcesByPath.set(
          specPath,
          insertPinnedSpecEntry(specSource, draft.templateId, {
            newId: draft.modelId,
            tools: draft.template.tools,
          }),
        )
      }

      if (draft.template.reasoning?.cannotDisable) {
        const reasoningSpecSource = sourcesByPath.get(reasoningSpecPath)
          ?? readFileSync(reasoningSpecPath, 'utf-8')

        sourcesByPath.set(
          reasoningSpecPath,
          insertAuditedCannotDisableEntry(
            reasoningSpecSource,
            draft.templateId,
            draft.modelId,
          ),
        )
      }
    } catch (exception) {
      console.error(
        `Could not draft "${draft.modelId}": ${exception.message}`,
      )
      process.exit(1)
    }
  }

  for (const [path, source] of sourcesByPath) {
    writeFileSync(path, source)
  }
}

function writeGithubOutput(drafts) {
  const outputFile = process.env.GITHUB_OUTPUT

  if (!outputFile) {
    return
  }

  const draftIds = drafts.map(draft => draft.modelId)
  const commitSubject = draftIds.length === 1
    ? `feat(models): draft an entry for ${draftIds[0]}`
    : `feat(models): draft entries for ${draftIds.length} new models`

  appendFileSync(outputFile, `draft_count=${drafts.length}\n`)
  appendFileSync(outputFile, `draft_ids=${draftIds.join(',')}\n`)
  appendFileSync(outputFile, `commit_subject=${commitSubject}\n`)
}

function writeRunnerTempLog(report) {
  if (!process.env.RUNNER_TEMP) {
    return
  }

  writeFileSync(
    `${process.env.RUNNER_TEMP}/new-family-drafts.log`,
    `${report}\n`,
  )
}
