#!/usr/bin/env node

/**
 * Fails when the server code that the Worker runs at startup grows past a
 * budget. Starting from `.output/server/index.mjs`, it follows every static
 * `import` and `export ... from` between the built chunks and sums their
 * bytes. A dynamic `import()` is not followed, because that chunk loads on
 * first use and not at startup. Everything in this set is parsed, compiled
 * and executed in the Worker's global scope, which Cloudflare validates
 * against the 1 second startup limit on every deploy (error 10021). The size
 * is a deterministic signal, unlike a timed startup run. Exit 1 means over
 * budget, or a static import that points to no file (the parser no longer
 * reads the build correctly, so the total cannot be trusted); exit 2 means
 * the build output is missing. See
 * docs/worker-startup.md, section 7 (BES-633).
 *
 * Usage:
 *   node scripts/ci/eager-server-code-budget.mjs [--server-dir=.output/server]
 *     [--budget-kib=4608]
 */

/* eslint-disable no-console */

import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_SERVER_DIR = '.output/server'

export const DEFAULT_BUDGET_KIB = 4608

const STATIC_IMPORT_PATTERN
  = /\bimport\s*(?:[^'"();]*?\bfrom\s*)?["']([^"']+)["']/g

const STATIC_REEXPORT_PATTERN
  = /\bexport\s*(?:\*|\{[^}]*\})\s*(?:as\s+[\w$]+\s*)?from\s*["']([^"']+)["']/g

export function findStaticSpecifiers(source) {
  const specifiers = new Set()

  for (const pattern of [STATIC_IMPORT_PATTERN, STATIC_REEXPORT_PATTERN]) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1]

      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        specifiers.add(specifier)
      }
    }
  }

  return [...specifiers]
}

export function collectEagerFiles(entryFile) {
  const files = new Map()
  const unresolved = []
  const queue = [{ file: resolve(entryFile), importer: null }]

  while (queue.length > 0) {
    const { file, importer } = queue.shift()

    if (files.has(file)) {
      continue
    }

    if (!existsSync(file) || !statSync(file).isFile()) {
      unresolved.push({ file, importer })

      continue
    }

    const source = readFileSync(file, 'utf8')

    files.set(file, statSync(file).size)

    for (const specifier of findStaticSpecifiers(source)) {
      queue.push({ file: resolve(dirname(file), specifier), importer: file })
    }
  }

  return { files, unresolved }
}

export function checkEagerServerCode({ serverDir, budgetKib }) {
  const entryFile = join(serverDir, 'index.mjs')

  if (!existsSync(entryFile)) {
    return {
      status: 'missing',
      message: `${entryFile} not found. Run the build first.`,
    }
  }

  const { files, unresolved } = collectEagerFiles(entryFile)
  const totalBytes = [...files.values()].reduce((sum, size) => {
    return sum + size
  }, 0)
  const totalKib = totalBytes / 1024
  const rows = [...files]
    .sort((left, right) => right[1] - left[1])
    .map(([file, size]) => {
      return {
        file: relative(serverDir, file),
        kib: size / 1024,
      }
    })

  const unresolvedRows = unresolved.map(({ file, importer }) => {
    return {
      file: relative(serverDir, file),
      importer: importer ? relative(serverDir, importer) : null,
    }
  })
  let status = 'ok'

  if (unresolvedRows.length > 0) {
    status = 'unresolved'
  } else if (totalKib > budgetKib) {
    status = 'over'
  }

  return {
    status,
    totalKib,
    budgetKib,
    rows,
    unresolved: unresolvedRows,
  }
}

function readArgument(name, fallback) {
  const prefix = `--${name}=`
  const argument = process.argv.find((value) => {
    return value.startsWith(prefix)
  })

  return argument ? argument.slice(prefix.length) : fallback
}

function formatKib(kib) {
  return `${kib.toFixed(1)} KiB`
}

function main() {
  const serverDir = readArgument('server-dir', DEFAULT_SERVER_DIR)
  const budgetKib = Number(
    readArgument(
      'budget-kib',
      process.env.EAGER_SERVER_CODE_BUDGET_KIB || DEFAULT_BUDGET_KIB,
    ),
  )
  const result = checkEagerServerCode({ serverDir, budgetKib })

  if (result.status === 'missing') {
    console.error(`::error::${result.message}`)
    process.exit(2)
  }

  const summary = [
    '### Server code run at Worker startup',
    '',
    `Total: **${formatKib(result.totalKib)}** of a `
    + `${formatKib(result.budgetKib)} budget in ${result.rows.length} files.`,
    '',
    '| File | Size |',
    '| --- | --- |',
    ...result.rows.slice(0, 10).map((row) => {
      return `| ${row.file} | ${formatKib(row.kib)} |`
    }),
    '',
    'See docs/worker-startup.md, section 7.',
  ].join('\n')

  console.log(summary)

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  }

  if (result.status === 'unresolved') {
    for (const row of result.unresolved) {
      console.error(
        `::error::${row.importer} imports ${row.file}, which is not a file `
        + 'in the build. The script no longer reads the built imports '
        + 'correctly, so its total cannot be trusted. Fix the import '
        + 'patterns in scripts/ci/eager-server-code-budget.mjs.',
      )
    }
    process.exit(1)
  }

  if (result.status === 'over') {
    console.error(
      `::error::The server code run at Worker startup is `
      + `${formatKib(result.totalKib)}, over the `
      + `${formatKib(result.budgetKib)} budget. Something heavy is now `
      + 'imported statically from a plugin, a middleware or a route that '
      + 'loads eagerly. Load it with a dynamic import() where it is used. '
      + 'See docs/worker-startup.md, section 7.',
    )
    process.exit(1)
  }
}

const isEntryPoint = process.argv[1]
  && fileURLToPath(import.meta.url) === process.argv[1]

if (isEntryPoint) {
  main()
}
