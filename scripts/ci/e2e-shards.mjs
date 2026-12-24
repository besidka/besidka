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
 * shard, in two lanes side by side. The last shard has one lane, for the files
 * that need the runner to themselves. Every shard computes the same assignment
 * from the same inputs.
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

/**
 * Lanes run side by side on one runner and share its server. Each lane has
 * its own user (see LANE_PROJECTS in playwright.config.ts).
 */
export const LANES_PER_SHARD = 2

/**
 * Specs that measure the chat's scroll position while a reply streams in. The
 * page loses the race when another lane takes the CPU, so these files get the
 * last shard for themselves, in one lane.
 */
export const FILES_THAT_RUN_ALONE = [
  'chat/approval-scroll.spec.ts',
  'chat/composer-overlays-spacer.spec.ts',
  'chat/scroll-spacer.spec.ts',
]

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

/**
 * Returns the parts that shard `index` runs side by side. The last shard has
 * one lane with the files that run alone. The other files are split over the
 * lanes of the other shards. A single shard runs everything in one lane.
 */
export function selectLanes(entries, weights, {
  index,
  count,
  lanes,
  alone = FILES_THAT_RUN_ALONE,
}) {
  if (count === 1) {
    return toLanes(assignShards(entries, weights, 1))
  }

  if (index === count) {
    return toLanes(assignShards(
      entries.filter(entry => alone.includes(entry.file)),
      weights,
      1,
    ))
  }

  const parts = assignShards(
    entries.filter(entry => !alone.includes(entry.file)),
    weights,
    (count - 1) * lanes,
  )

  return toLanes(parts.slice((index - 1) * lanes, index * lanes))
}

function toLanes(parts) {
  return parts
    .filter(part => part.files.length > 0)
    .map((part) => {
      return { files: part.files.sort(), seconds: part.seconds }
    })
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
  const lanes = selectLanes(entries, readWeights(), {
    index,
    count,
    lanes: LANES_PER_SHARD,
  })

  console.log(`E2E shard ${index}/${count} of ${entries.length} spec files`)

  lanes.forEach((lane, laneIndex) => {
    console.log(
      `Lane ${laneIndex + 1}: ${lane.files.length} spec files, `
      + `about ${Math.round(lane.seconds)} s of tests`,
    )
    lane.files.forEach(file => console.log(`  - ${file}`))
  })

  if (ownArgs.includes('--print')) {
    return 0
  }

  if (lanes.length === 0) {
    console.log('No spec files in this shard.')

    return 0
  }

  const result = spawnSync(
    'pnpm',
    ['exec', 'playwright', 'test', ...passthrough],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        E2E_LANES: JSON.stringify(lanes.map(lane => lane.files)),
      },
    },
  )

  return result.status ?? 1
}

const isDirectRun
  = process.argv[1] === fileURLToPath(import.meta.url)

if (isDirectRun) {
  process.exit(main())
}
