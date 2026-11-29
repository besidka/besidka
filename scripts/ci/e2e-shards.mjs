#!/usr/bin/env node

/**
 * Runs one time-balanced shard of the Playwright suite.
 *
 * Playwright's own `--shard` cuts contiguous blocks with the same number of
 * tests, so a shard that holds a few slow spec files finishes minutes after
 * the others. This script lists the spec files Playwright would run, gives
 * each one a weight from `tests/e2e/shard-weights.json` (a file that is not in
 * the table counts DEFAULT_SECONDS_PER_TEST seconds for each of its tests, so
 * a new spec is never skipped), spreads the files over the shards with the
 * longest-processing-time rule, and runs only the files of the requested
 * shard. Every shard computes the same assignment from the same inputs.
 *
 * Usage:
 *   node scripts/ci/e2e-shards.mjs <index>/<count> [-- <playwright args>]
 *   node scripts/ci/e2e-shards.mjs <index>/<count> --print
 *
 * Refresh the weights with scripts/ci/e2e-shard-weights.mjs. See
 * docs/ci-speed-audit.md.
 */

/* eslint-disable no-console */

import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const DEFAULT_SECONDS_PER_TEST = 4

export const SPEC_DIRECTORY = 'tests/e2e'

const WEIGHTS_FILE = fileURLToPath(
  new URL('../../tests/e2e/shard-weights.json', import.meta.url),
)

const MAX_LIST_OUTPUT_BYTES = 64 * 1024 * 1024

export function parseShardArgument(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? '')

  if (!match) {
    throw new Error(`Expected <index>/<count>, got "${value}"`)
  }

  const index = Number(match[1])
  const count = Number(match[2])

  if (count < 1 || index < 1 || index > count) {
    throw new Error(`Shard ${index}/${count} is out of range`)
  }

  return { index, count }
}

export function weightOfFile(entry, weights) {
  const known = weights[entry.file]

  if (typeof known === 'number' && known >= 0) {
    return known
  }

  return entry.tests * DEFAULT_SECONDS_PER_TEST
}

export function assignShards(entries, weights, count) {
  const ranked = entries
    .map((entry) => {
      return { file: entry.file, weight: weightOfFile(entry, weights) }
    })
    .sort((first, second) => {
      if (first.weight !== second.weight) {
        return second.weight - first.weight
      }

      return first.file.localeCompare(second.file)
    })
  const shards = Array.from({ length: count }, () => {
    return { files: [], seconds: 0 }
  })

  for (const { file, weight } of ranked) {
    const lightest = shards.reduce((best, shard) => {
      return shard.seconds < best.seconds ? shard : best
    })

    lightest.files.push(file)
    lightest.seconds += weight
  }

  return shards
}

export function toFilePattern(file) {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  return `${SPEC_DIRECTORY}/${escaped}$`
}

export function collectSpecEntries(report) {
  const testCounts = new Map()

  function visit(suite) {
    for (const spec of suite.specs ?? []) {
      const file = spec.file ?? suite.file

      testCounts.set(file, (testCounts.get(file) ?? 0) + 1)
    }

    for (const child of suite.suites ?? []) {
      visit(child)
    }
  }

  for (const suite of report.suites ?? []) {
    visit(suite)
  }

  return [...testCounts.entries()].map(([file, tests]) => {
    return { file, tests }
  })
}

function listSpecEntries() {
  const output = execFileSync(
    'pnpm',
    ['exec', 'playwright', 'test', '--list', '--reporter=json'],
    {
      encoding: 'utf8',
      maxBuffer: MAX_LIST_OUTPUT_BYTES,
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  const entries = collectSpecEntries(JSON.parse(output))

  return entries.filter((entry) => {
    return entry.file !== 'auth.setup.ts'
  })
}

function readWeights() {
  return JSON.parse(readFileSync(WEIGHTS_FILE, 'utf8')).files
}

function main() {
  const args = process.argv.slice(2)
  const separator = args.indexOf('--')
  const ownArgs = separator === -1 ? args : args.slice(0, separator)
  const passthrough = separator === -1 ? [] : args.slice(separator + 1)
  const { index, count } = parseShardArgument(ownArgs[0])
  const entries = listSpecEntries()
  const shards = assignShards(entries, readWeights(), count)
  const files = shards[index - 1].files.sort()

  console.log(
    `E2E shard ${index}/${count}: ${files.length} of ${entries.length} spec `
    + `files, about ${Math.round(shards[index - 1].seconds)} s of tests`,
  )
  files.forEach(file => console.log(`  - ${file}`))

  if (ownArgs.includes('--print')) {
    return 0
  }

  if (files.length === 0) {
    console.log('No spec files in this shard.')

    return 0
  }

  const result = spawnSync(
    'pnpm',
    ['exec', 'playwright', 'test', ...files.map(toFilePattern), ...passthrough],
    { stdio: 'inherit' },
  )

  return result.status ?? 1
}

const isDirectRun
  = process.argv[1] === fileURLToPath(import.meta.url)

if (isDirectRun) {
  process.exit(main())
}
