#!/usr/bin/env node

/**
 * Runs inside `.github/workflows/pr-ops.yml` (BES-645): opens, edits and
 * merges pull requests and attaches media, as the owner of `PR_OPS_TOKEN`.
 * Start it with `node scripts/pr.mjs`.
 *
 * `merge` refuses unless all of this is true:
 * - the pull request is open, ready, from this repository and targets `main`;
 * - its head is still the reviewed commit (`PR_HEAD_SHA`);
 * - the `CI` status and the `PR check` job passed, and no other check failed
 *   or is still running;
 * - no production deploy is running, because one change ships at a time;
 * - it changes nothing reserved for the owner. Legal notices, the consent
 *   version, their switches and a migration that drops or rebuilds a table are
 *   always refused: the owner merges those on GitHub. Any other migration
 *   needs `OWNER_APPROVED_DATA_CHANGE=true`.
 *
 * Every value arrives through the environment, never through the shell.
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { findAttribution, stripAttribution } from './attribution.mjs'
import { STATUS_CONTEXT } from './merge-gate.mjs'

const TYPES = 'feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert'
  + '|security|legal|kludge|ai|content'
const TITLE_PATTERN = new RegExp(`^(?:${TYPES})(?:\\([\\w./-]+\\))?!?: \\S`)
const BRANCH_PATTERN = new RegExp(`^(?:${TYPES})/BES-\\d+-[a-z0-9.-]+$`)
const MEDIA_BUCKET = 'besidka-preview'
const MEDIA_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.mov', '.webm',
]
const MAX_MEDIA_FILES = 50
const PASSING_CONCLUSIONS = ['success', 'skipped', 'neutral']

const LEGAL_PATHS = [
  /^shared\/utils\/legal-notices\.ts$/,
]
const LEGAL_LINES = new RegExp([
  'CURRENT_CONSENT_VERSION\\s*=',
  'LEGAL_NOTICE_SWEEP_ENABLED',
  'FEATURES_ROLLOUT_ENABLED',
  'legal_notice_approvals',
  'legal_consent_version_approvals',
].join('|'))
const LEGAL_LINES_EXEMPT = /^(?:docs|tests|scripts)\/|\.md$/
const MIGRATION_PATHS = /^\.drizzle\/.*\.sql$/
const DESTRUCTIVE_SQL = /\bDROP\s+TABLE\b|__new_/i

export function assertTitle(title) {
  if (!TITLE_PATTERN.test(title)) {
    throw new Error(
      `The title "${title}" is not a conventional commit subject`,
    )
  }
}

export function assertBranch(branch) {
  if (!BRANCH_PATTERN.test(branch)) {
    throw new Error(
      `The branch "${branch}" does not match <type>/BES-<n>-<summary>`,
    )
  }
}

/**
 * Splits `git diff --unified=0` into the changed lines of each file. A line
 * counts whether it was added or removed.
 */
export function parseDiff(diff) {
  const files = new Map()
  let path = null
  let isInHunk = false

  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      path = line.match(/ b\/(.+)$/)?.[1] ?? null
      isInHunk = false
      files.set(path, [])
    } else if (line.startsWith('@@')) {
      isInHunk = true
    } else if (isInHunk && /^[+-]/.test(line)) {
      files.get(path).push(line)
    }
  }

  return files
}

export function findOwnerOnlyChanges(files) {
  const legal = []
  const destructive = []
  const migrations = []

  for (const [path, lines] of files) {
    const isLegalPath = LEGAL_PATHS.some(pattern => pattern.test(path))
    const hasLegalLine = !LEGAL_LINES_EXEMPT.test(path)
      && lines.some(line => LEGAL_LINES.test(line))

    if (isLegalPath || hasLegalLine) {
      legal.push(path)
    }

    if (MIGRATION_PATHS.test(path)) {
      migrations.push(path)

      if (lines.some(line => DESTRUCTIVE_SQL.test(line))) {
        destructive.push(path)
      }
    }
  }

  return { legal, destructive, migrations }
}

export function assertOwnerRules(files, isDataChangeApproved) {
  const { legal, destructive, migrations } = findOwnerOnlyChanges(files)

  if (legal.length) {
    throw new Error(
      'Only the owner merges a legal announcement change, on GitHub: '
      + legal.join(', '),
    )
  }

  if (destructive.length) {
    throw new Error(
      'Only the owner merges a migration that drops or rebuilds a table, '
      + `on GitHub: ${destructive.join(', ')}`,
    )
  }

  if (migrations.length && !isDataChangeApproved) {
    throw new Error(
      'This changes the production database, so it needs the owner\'s '
      + `approval first: ${migrations.join(', ')}`,
    )
  }
}

export function assertMergeable(pull, { repository, headSha }) {
  const problems = []

  if (!/^[0-9a-f]{40}$/.test(headSha)) {
    problems.push('head-sha must be the full reviewed commit')
  }

  if (pull.state !== 'open') {
    problems.push(`it is ${pull.merged ? 'merged' : pull.state}`)
  }

  if (pull.draft) {
    problems.push('it is a draft')
  }

  if (pull.base.ref !== 'main') {
    problems.push(`its base is ${pull.base.ref}, not main`)
  }

  if (pull.head.repo?.full_name !== repository) {
    problems.push('its branch is in another repository')
  }

  if (pull.head.sha !== headSha) {
    problems.push(`its head is ${pull.head.sha}, not the reviewed ${headSha}`)
  }

  if (problems.length) {
    throw new Error(`#${pull.number} cannot merge: ${problems.join('; ')}`)
  }
}

export function assertChecks({ statuses, checkRuns }) {
  const problems = []
  const ci = statuses.find(status => status.context === STATUS_CONTEXT)
  const latestRuns = new Map()

  for (const run of checkRuns) {
    const known = latestRuns.get(run.name)

    if (!known || run.id > known.id) {
      latestRuns.set(run.name, run)
    }
  }

  if (ci?.state !== 'success') {
    problems.push(
      `${STATUS_CONTEXT} is ${ci?.state ?? 'missing'}`
      + `${ci?.description ? ` (${ci.description})` : ''}`,
    )
  }

  if (latestRuns.get('PR check')?.conclusion !== 'success') {
    problems.push('"PR check" has not passed')
  }

  for (const status of statuses) {
    if (status !== ci && status.state !== 'success') {
      problems.push(`"${status.context}" is ${status.state}`)
    }
  }

  for (const run of latestRuns.values()) {
    if (run.name !== 'PR check' && run.status !== 'completed') {
      problems.push(`"${run.name}" is still running`)
    } else if (
      run.name !== 'PR check'
      && !PASSING_CONCLUSIONS.includes(run.conclusion)
    ) {
      problems.push(`"${run.name}" ended with ${run.conclusion}`)
    }
  }

  if (problems.length) {
    throw new Error(`Checks are not green: ${problems.join('; ')}`)
  }
}

export function altText(key) {
  const name = basename(key, extname(key))

  return name.replace(/^\d+[-_]/, '').replace(/[-_]+/g, ' ').trim() || name
}

function run(command, args, token) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ...(token ? { GH_TOKEN: token } : {}) },
  })
}

function api(path, { method = 'GET', body, token } = {}) {
  const args = ['api', '-X', method, path]

  if (!body) {
    return JSON.parse(run('gh', args, token) || 'null')
  }

  const file = join(mkdtempSync(join(tmpdir(), 'pr-ops-')), 'body.json')

  writeFileSync(file, JSON.stringify(body))

  return JSON.parse(run('gh', [...args, '--input', file], token) || 'null')
}

function report(message) {
  console.log(`::notice title=PR Ops::${message}`)
}

function assertNoAttribution(text, place) {
  const lines = findAttribution(text)

  if (lines.length) {
    throw new Error(`${place} has an attribution line: ${lines.join(' | ')}`)
  }
}

function openPullRequest({ repository, input }) {
  assertBranch(input.branch)
  assertTitle(input.title)

  const pull = api(`repos/${repository}/pulls`, {
    method: 'POST',
    body: {
      head: input.branch,
      base: input.base || 'main',
      title: input.title,
      body: stripAttribution(input.body),
    },
  })

  assertNoAttribution(pull.body, `The body of #${pull.number}`)
  report(`Opened #${pull.number} ${pull.html_url}`)
}

function editPullRequest({ repository, input }) {
  const changes = {}

  if (input.title) {
    assertTitle(input.title)
    changes.title = input.title
  }

  if (input.body) {
    changes.body = stripAttribution(input.body)
  }

  if (!Object.keys(changes).length) {
    throw new Error('Nothing to edit: give a title or a body')
  }

  const pull = api(`repos/${repository}/pulls/${input.number}`, {
    method: 'PATCH',
    body: changes,
  })

  assertNoAttribution(pull.body, `The body of #${pull.number}`)
  report(`Edited #${pull.number} ${pull.html_url}`)
}

async function cloudflare(path, options = {}) {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}`
    + `/r2/buckets/${MEDIA_BUCKET}/objects${path}`,
    {
      ...options,
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` },
    },
  )

  if (!response.ok) {
    throw new Error(`Cloudflare R2 answered ${response.status} for ${path}`)
  }

  return response
}

function objectPath(key) {
  return `/${key.split('/').map(encodeURIComponent).join('/')}`
}

async function attachMedia({ repository, input }) {
  const prefix = `pr-media/${input.number}/`
  const listing = await cloudflare(`?prefix=${encodeURIComponent(prefix)}`)
  const { result } = await listing.json()
  const keys = result.map(object => object.key).sort().filter((key) => {
    return MEDIA_EXTENSIONS.includes(extname(key).toLowerCase())
  })

  if (!keys.length || keys.length > MAX_MEDIA_FILES) {
    throw new Error(
      `Expected 1 to ${MAX_MEDIA_FILES} media files under ${prefix}, `
      + `found ${keys.length}`,
    )
  }

  const directory = mkdtempSync(join(tmpdir(), 'pr-media-'))
  const attachments = []

  for (const key of keys) {
    const response = await cloudflare(objectPath(key))
    const file = join(directory, basename(key))

    writeFileSync(file, Buffer.from(await response.arrayBuffer()))
    attachments.push('--attach', `${file}#${altText(key)}`)
  }

  run('gh', [
    'pr', 'edit', input.number, '--repo', repository, ...attachments,
  ])

  const pull = api(`repos/${repository}/pulls/${input.number}`)
  const uploaded = pull.body.match(/github\.com\/user-attachments\//g) ?? []

  assertNoAttribution(pull.body, `The body of #${pull.number}`)

  if (uploaded.length < keys.length) {
    throw new Error(
      `Only ${uploaded.length} of ${keys.length} files are in the body`,
    )
  }

  for (const key of keys) {
    await cloudflare(objectPath(key), { method: 'DELETE' })
  }

  report(`Attached ${keys.length} files to #${pull.number} ${pull.html_url}`)
}

function assertNoRunningDeploy(repository, token) {
  for (const status of ['in_progress', 'queued', 'pending', 'waiting']) {
    const { total_count: total } = api(
      `repos/${repository}/actions/workflows/production.yml/runs`
      + `?branch=main&status=${status}&per_page=1`,
      { token },
    )

    if (total) {
      throw new Error('A production deploy is running, merge after it ends')
    }
  }
}

function readChecks(repository, sha, token) {
  const { statuses } = api(
    `repos/${repository}/commits/${sha}/status?per_page=100`,
    { token },
  )
  const checkRuns = []

  for (let page = 1; ; page++) {
    const { check_runs: batch } = api(
      `repos/${repository}/commits/${sha}/check-runs`
      + `?per_page=100&page=${page}`,
      { token },
    )

    checkRuns.push(...batch)

    if (batch.length < 100) {
      return { statuses, checkRuns }
    }
  }
}

function readChangedFiles(headSha) {
  run('git', ['fetch', '--no-tags', 'origin', headSha])

  return parseDiff(run('git', [
    'diff', '--unified=0', '--no-renames', '--no-ext-diff',
    `origin/main...${headSha}`,
  ]))
}

function mergePullRequest({ repository, input }) {
  const token = process.env.READ_TOKEN
  const { headSha, number } = input
  const pull = api(`repos/${repository}/pulls/${number}`)

  assertMergeable(pull, { repository, headSha })
  assertChecks(readChecks(repository, headSha, token))
  assertOwnerRules(readChangedFiles(headSha), input.isDataChangeApproved)
  assertNoRunningDeploy(repository, token)

  const { sha } = api(`repos/${repository}/pulls/${number}/merge`, {
    method: 'PUT',
    body: { merge_method: 'squash', sha: headSha },
  })
  const { commit } = api(`repos/${repository}/commits/${sha}`)

  assertNoAttribution(commit.message, `The merge commit ${sha}`)
  report(`Merged #${number} as ${sha}`)
}

async function main() {
  const { env } = process
  const input = {
    number: env.PR_NUMBER ?? '',
    branch: env.PR_BRANCH ?? '',
    base: env.PR_BASE ?? '',
    title: (env.PR_TITLE ?? '').trim(),
    body: env.PR_BODY ?? '',
    headSha: env.PR_HEAD_SHA ?? '',
    isDataChangeApproved: env.OWNER_APPROVED_DATA_CHANGE === 'true',
  }
  const operations = {
    open: openPullRequest,
    edit: editPullRequest,
    attach: attachMedia,
    merge: mergePullRequest,
  }
  const operation = operations[env.OPERATION]

  if (!operation) {
    throw new Error(`Unknown operation "${env.OPERATION}"`)
  }

  if (env.OPERATION !== 'open' && !/^[1-9]\d*$/.test(input.number)) {
    throw new Error('A pull request number is required')
  }

  if (!env.GH_TOKEN) {
    throw new Error('PR_OPS_TOKEN is not set in the pr-ops environment')
  }

  await operation({ repository: env.GITHUB_REPOSITORY, input })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main()
  } catch (exception) {
    const details = exception.stderr?.trim() || exception.message

    console.log(
      `::error title=PR Ops::${details.replace(/\r?\n/g, '%0A')}`,
    )
    process.exit(1)
  }
}
