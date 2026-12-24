#!/usr/bin/env node

/**
 * Copies the hashed scripts and styles of a build into Workers KV before that
 * build is deployed. A deploy takes about a minute to reach every edge, and
 * each Worker version only serves its own static files, so for that minute a
 * page of one build can ask the other build for its chunks. The Worker then
 * answers from this archive (`server/utils/http/build-asset-archive.ts`), and
 * a tab that stayed open keeps working for as long as the entries live
 * (BES-606). See docs/chunk-load-recovery.md.
 *
 * One deploy is one or two bulk API requests, whatever the number of files.
 *
 * Usage:
 *   node scripts/ci/archive-build-assets.mjs [--env=production]
 *     [--assets-dir=.output/public/_nuxt] [--local] [--dry-run]
 */

/* eslint-disable no-console */

import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BUILD_ASSET_ARCHIVE_TTL_SECONDS,
  BUILD_ASSET_KEY_PREFIX,
  isArchivedBuildAssetName,
} from '../../shared/utils/build-asset-archive.ts'

export const DEFAULT_ASSETS_DIR = '.output/public/_nuxt'

export function collectArchiveEntries(assetsDir) {
  return readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => {
      return entry.isFile() && isArchivedBuildAssetName(entry.name)
    })
    .map((entry) => {
      return {
        key: `${BUILD_ASSET_KEY_PREFIX}${entry.name}`,
        value: readFileSync(join(assetsDir, entry.name)).toString('base64'),
        base64: true,
        expiration_ttl: BUILD_ASSET_ARCHIVE_TTL_SECONDS,
      }
    })
}

export function createWranglerArguments({ file, env, isLocal }) {
  return [
    'exec',
    'wrangler',
    'kv',
    'bulk',
    'put',
    file,
    '--binding=KV',
    ...(env ? [`--env=${env}`] : []),
    isLocal ? '--local' : '--remote',
  ]
}

function readOption(name) {
  const prefix = `--${name}=`
  const argument = process.argv.find((value) => {
    return value.startsWith(prefix)
  })

  return argument?.slice(prefix.length)
}

function main() {
  const assetsDir = resolve(readOption('assets-dir') || DEFAULT_ASSETS_DIR)

  if (!existsSync(assetsDir)) {
    console.error(`No build assets in ${assetsDir}. Run the build first.`)
    process.exit(2)
  }

  const entries = collectArchiveEntries(assetsDir)

  if (!entries.length) {
    console.error(`No hashed script or style in ${assetsDir}.`)
    process.exit(1)
  }

  console.log(`Archiving ${entries.length} build assets.`)

  if (process.argv.includes('--dry-run')) {
    return
  }

  const workDir = mkdtempSync(join(tmpdir(), 'build-assets-'))
  const file = join(workDir, 'entries.json')

  try {
    writeFileSync(file, JSON.stringify(entries))

    const { status } = spawnSync(
      'pnpm',
      createWranglerArguments({
        file,
        env: readOption('env'),
        isLocal: process.argv.includes('--local'),
      }),
      { stdio: 'inherit' },
    )

    process.exitCode = status ?? 1
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
}
