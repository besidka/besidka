#!/usr/bin/env node

/**
 * Rebuilds tests/e2e/shard-weights.json from the Playwright HTML reports that
 * CI uploads (the `playwright-report-<shard>` artifacts of a green Preview
 * Build run).
 *
 * Usage:
 *   gh run download <run id> -p 'playwright-report-*' -D /tmp/e2e-reports
 *   node scripts/ci/e2e-shard-weights.mjs /tmp/e2e-reports
 *
 * Each report keeps its per-test duration inside one base64 zip in
 * index.html. The weight of a spec file is the sum of its test durations in
 * seconds, rounded up, from the chromium projects; `unzip` must be installed.
 * Files that are not in any report keep no entry and fall back to the default
 * in scripts/ci/e2e-shards.mjs. See docs/ci-speed-audit.md.
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WEIGHTS_FILE = fileURLToPath(
  new URL('../../tests/e2e/shard-weights.json', import.meta.url),
)

const REPORT_TEMPLATE_PATTERN
  = /<template id="playwrightReportBase64">data:application\/zip;base64,([^<]+)<\/template>/

// `chromium`, or `chromium-<n>` for a lane of scripts/ci/e2e-shards.mjs
const MEASURED_PROJECT = /^chromium(-\d+)?$/

export function extractReportArchive(html) {
  const match = REPORT_TEMPLATE_PATTERN.exec(html)

  if (!match) {
    throw new Error('No embedded Playwright report found in index.html')
  }

  return Buffer.from(match[1], 'base64')
}

export function sumFileSeconds(fileReports) {
  const milliseconds = new Map()

  for (const fileReport of fileReports) {
    for (const test of fileReport.tests ?? []) {
      if (!MEASURED_PROJECT.test(test.projectName)) {
        continue
      }

      milliseconds.set(
        fileReport.fileName,
        (milliseconds.get(fileReport.fileName) ?? 0) + test.duration,
      )
    }
  }

  return Object.fromEntries(
    [...milliseconds.entries()]
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([file, duration]) => [file, Math.ceil(duration / 1000)]),
  )
}

function readFileReports(reportDirectory) {
  const workDirectory = mkdtempSync(join(tmpdir(), 'e2e-report-'))

  try {
    const archivePath = join(workDirectory, 'report.zip')

    writeFileSync(
      archivePath,
      extractReportArchive(
        readFileSync(join(reportDirectory, 'index.html'), 'utf8'),
      ),
    )
    execFileSync('unzip', ['-oq', archivePath, '-d', workDirectory])

    return readdirSync(workDirectory)
      .filter(name => name.endsWith('.json') && name !== 'report.json')
      .map((name) => {
        return JSON.parse(readFileSync(join(workDirectory, name), 'utf8'))
      })
  } finally {
    rmSync(workDirectory, { recursive: true, force: true })
  }
}

function main() {
  const root = process.argv[2]

  if (!root) {
    console.error('Usage: node scripts/ci/e2e-shard-weights.mjs <reports dir>')

    return 1
  }

  const fileReports = readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .flatMap(entry => readFileReports(join(root, entry.name)))
  const files = sumFileSeconds(fileReports)

  if (Object.keys(files).length === 0) {
    console.error(`No chromium test found in the reports of ${root}`)

    return 1
  }

  writeFileSync(
    WEIGHTS_FILE,
    `${JSON.stringify({ unit: 'seconds', files }, null, 2)}\n`,
  )
  console.log(`Wrote ${Object.keys(files).length} spec files to ${WEIGHTS_FILE}`)

  return 0
}

const isDirectRun
  = process.argv[1] === fileURLToPath(import.meta.url)

if (isDirectRun) {
  process.exit(main())
}
