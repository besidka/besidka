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
 * - it changes nothing reserved for the owner. Code that names the switches of
 *   the notice emails and of the feature rollout, the baseline consent version
 *   or the legal approval tables, and a migration that drops or rebuilds a
 *   table are always refused: the owner merges those on GitHub. A legal notice,
 *   the consent version, the text of a legal page and any other migration need
 *   `OWNER_APPROVED=true`, set only after the owner approved that change.
 *
 * `delete-branch` (BES-756) removes the branch of dropped work. It refuses a
 * branch without a project name, which covers `main` and the service branches,
 * a branch with an open pull request, and one whose head is not `PR_HEAD_SHA`.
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
const COMMIT_PATTERN = /^[0-9a-f]{40}$/
// Nuxt Studio commits here, see studio-publish.mjs.
export const STUDIO_BRANCH = 'content/studio'
// Jobs that wait for the merge themselves, or that only set the CI status.
const UNCOUNTED_JOBS = ['PR check', 'Merge gate', 'Studio publish']
const MEDIA_BUCKET = 'besidka-preview'
const MEDIA_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.mov', '.webm',
]
const MAX_MEDIA_FILES = 50
const DEPLOY_STATES = [
  'requested', 'queued', 'pending', 'waiting', 'in_progress',
]
const PASSING_CONCLUSIONS = ['success', 'skipped', 'neutral']

const LEGAL_NOTICES_PATH = /^shared\/utils\/legal-notices\.ts$/
const CONSENT_VERSION_LINES = /current_?consent_?version\s*=/i
const RESERVED_LINES = new RegExp([
  'baseline_?approved_?consent_?version',
  'legal_?notice_?sweep_?enabled',
  'features_?rollout_?enabled',
  'legal_?notice_?approvals',
  'legal_?consent_?version_?approvals',
].join('|'), 'i')
// A drizzle snapshot describes the whole database, so every new migration has
// the approval table names in it. The SQL file beside it stays checked.
const LINES_EXEMPT = new RegExp([
  '^(?:docs|tests)/',
  '\\.md$',
  '^\\.drizzle/.+/snapshot\\.json$',
  '^scripts/(?:ci/pr-ops|test-affected-check)\\.mjs$',
].join('|'))
const LEGAL_TEXT_PATHS = /^content\/legal\//
const MIGRATION_PATHS = /^\.drizzle\/.*\.sql$/
const MIGRATION_CONFIG_LINES = /migrations_(?:dir|pattern)/
const DESTRUCTIVE_SQL = /\bDROP\s+TABLE\b|__new_/i

export function assertTitle(title) {
  if (!TITLE_PATTERN.test(title)) {
    throw new Error(
      `The title "${title}" is not a conventional commit subject`,
    )
  }
}

export function assertBranch(branch) {
  if (branch !== STUDIO_BRANCH && !BRANCH_PATTERN.test(branch)) {
    throw new Error(
      `The branch "${branch}" does not match <type>/BES-<n>-<summary>`,
    )
  }
}

/**
 * `pulls` holds the open pull requests from this branch and into it.
 */
export function assertDeletable(branch, { headSha, currentSha, pulls }) {
  if (!BRANCH_PATTERN.test(branch)) {
    throw new Error(
      `Only a <type>/BES-<n>-<summary> branch can be deleted, not "${branch}"`,
    )
  }

  if (!COMMIT_PATTERN.test(headSha)) {
    throw new Error('head-sha must be the full head commit of the branch')
  }

  if (currentSha !== headSha) {
    throw new Error(`The head of ${branch} is ${currentSha}, not ${headSha}`)
  }

  if (pulls.length) {
    const numbers = pulls.map(pull => `#${pull.number}`).join(', ')

    throw new Error(`${branch} is used by an open pull request: ${numbers}`)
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
      path = line.match(/^diff --git a\/(.+) b\/\1$/)?.[1]
      isInHunk = false

      if (!path) {
        throw new Error(`Cannot read the path in "${line}"`)
      }

      files.set(path, [])
    } else if (line.startsWith('@@')) {
      isInHunk = true
    } else if (isInHunk && /^[+-]/.test(line)) {
      files.get(path).push(line)
    }
  }

  return files
}

/**
 * Tests the whole file, as written and without comments, so a statement split
 * over lines or by a comment does not pass.
 */
export function isDestructiveSql(sql) {
  const withoutComments = sql.replace(/\/\*[\s\S]*?\*\/|--.*$/gm, ' ')

  return DESTRUCTIVE_SQL.test(sql) || DESTRUCTIVE_SQL.test(withoutComments)
}

/**
 * `readFile` returns the content of a path at the reviewed commit, or an empty
 * string when the pull request deletes the file.
 */
export function findOwnerOnlyChanges(files, readFile) {
  const reserved = []
  const destructive = []
  const needsApproval = []

  for (const [path, lines] of files) {
    const checkedLines = LINES_EXEMPT.test(path) ? [] : lines

    if (checkedLines.some(line => RESERVED_LINES.test(line))) {
      reserved.push(path)
    }

    if (MIGRATION_PATHS.test(path) && isDestructiveSql(readFile(path))) {
      destructive.push(path)
    }

    if (
      MIGRATION_PATHS.test(path)
      || LEGAL_TEXT_PATHS.test(path)
      || LEGAL_NOTICES_PATH.test(path)
      || checkedLines.some(line => CONSENT_VERSION_LINES.test(line))
      || (path === 'wrangler.jsonc'
        && lines.some(line => MIGRATION_CONFIG_LINES.test(line)))
    ) {
      needsApproval.push(path)
    }
  }

  return { reserved, destructive, needsApproval }
}

/**
 * Returns the paths that merge only because of the owner's approval.
 */
export function assertOwnerRules(files, { isApproved, readFile }) {
  const {
    reserved,
    destructive,
    needsApproval,
  } = findOwnerOnlyChanges(files, readFile)

  if (reserved.length) {
    throw new Error(
      'Only the owner merges a change of the legal approvals, the notice '
      + `emails or the feature rollout, on GitHub: ${reserved.join(', ')}`,
    )
  }

  if (destructive.length) {
    throw new Error(
      'Only the owner merges a migration that drops or rebuilds a table, '
      + `on GitHub: ${destructive.join(', ')}`,
    )
  }

  if (needsApproval.length && !isApproved) {
    throw new Error(
      'A production database change, a legal text or a legal notice needs the '
      + `owner's approval first: ${needsApproval.join(', ')}`,
    )
  }

  return needsApproval
}

export function assertMergeable(pull, { repository, headSha }) {
  const problems = []

  if (!COMMIT_PATTERN.test(headSha)) {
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
    if (UNCOUNTED_JOBS.includes(run.name)) {
      continue
    }

    if (run.status !== 'completed') {
      problems.push(`"${run.name}" is still running`)
    } else if (!PASSING_CONCLUSIONS.includes(run.conclusion)) {
      problems.push(`"${run.name}" ended with ${run.conclusion}`)
    }
  }

  if (problems.length) {
    throw new Error(`Checks are not green: ${problems.join('; ')}`)
  }
}

/**
 * Every uploaded image is one `user-attachments` link in the body.
 */
export function countAttachments(body) {
  return (body?.match(/github\.com\/user-attachments\//g) ?? []).length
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

export function api(path, { method = 'GET', body, token } = {}) {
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
  if (!/^[a-z0-9]+$/.test(input.mediaBatch)) {
    throw new Error('A media batch is required')
  }

  const prefix = `pr-media/${input.number}/${input.mediaBatch}/`
  const listing = await cloudflare(
    `?per_page=1000&prefix=${encodeURIComponent(prefix)}`,
  )
  const { result } = await listing.json()
  const keys = result.map(object => object.key).sort().filter((key) => {
    return MEDIA_EXTENSIONS.includes(extname(key).toLowerCase())
  })

  if (!keys.length || keys.length > MAX_MEDIA_FILES) {
    throw new Error(
      `Expected 1 to ${MAX_MEDIA_FILES} media files, found ${keys.length}`,
    )
  }

  if (keys.length !== input.mediaCount || result.length !== keys.length) {
    throw new Error(
      `Expected ${input.mediaCount} media files, found ${keys.length} of `
      + `${result.length} uploaded objects`,
    )
  }

  const before = api(`repos/${repository}/pulls/${input.number}`)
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
  const uploaded = countAttachments(pull.body) - countAttachments(before.body)

  assertNoAttribution(pull.body, `The body of #${pull.number}`)

  if (uploaded !== keys.length) {
    throw new Error(
      `The body gained ${uploaded} attachments instead of ${keys.length}`,
    )
  }

  for (const key of keys) {
    await cloudflare(objectPath(key), { method: 'DELETE' })
  }

  report(`Attached ${keys.length} files to #${pull.number} ${pull.html_url}`)
}

export function assertNoRunningDeploy(repository, token) {
  for (const status of DEPLOY_STATES) {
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

export function readChecks(repository, sha, token) {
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
    '-c', 'core.quotePath=false',
    'diff', '--unified=0', '--no-renames', '--no-ext-diff',
    `origin/main...${headSha}`,
  ]))
}

function readFileAt(headSha, path) {
  const exists = run('git', ['ls-tree', '--name-only', headSha, '--', path])

  return exists.trim() ? run('git', ['show', `${headSha}:${path}`]) : ''
}

function mergePullRequest({ repository, input }) {
  const token = process.env.READ_TOKEN
  const { headSha, number } = input
  const pull = api(`repos/${repository}/pulls/${number}`)

  assertMergeable(pull, { repository, headSha })
  assertChecks(readChecks(repository, headSha, token))

  const approvedPaths = assertOwnerRules(readChangedFiles(headSha), {
    isApproved: input.isOwnerApproved,
    readFile: path => readFileAt(headSha, path),
  })

  if (approvedPaths.length) {
    report(`Merging as approved by the owner: ${approvedPaths.join(', ')}`)
  }

  assertNoRunningDeploy(repository, token)

  const { sha } = api(`repos/${repository}/pulls/${number}/merge`, {
    method: 'PUT',
    body: { merge_method: 'squash', sha: headSha },
  })
  const { commit } = api(`repos/${repository}/commits/${sha}`)

  assertNoAttribution(commit.message, `The merge commit ${sha}`)
  report(`Merged #${number} as ${sha}`)
}

function deleteBranch({ repository, input }) {
  const { branch, headSha } = input

  // Before the name goes into an API path.
  assertBranch(branch)

  const [owner] = repository.split('/')
  const { object } = api(`repos/${repository}/git/ref/heads/${branch}`)
  const pulls = [`head=${owner}:${branch}`, `base=${branch}`].flatMap(
    filter => api(`repos/${repository}/pulls?state=open&${filter}`),
  )

  assertDeletable(branch, { headSha, currentSha: object.sha, pulls })
  api(`repos/${repository}/git/refs/heads/${branch}`, { method: 'DELETE' })
  report(`Deleted ${branch}, its last commit was ${headSha}`)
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
    mediaBatch: env.MEDIA_BATCH ?? '',
    mediaCount: Number(env.MEDIA_COUNT ?? 0),
    isOwnerApproved: env.OWNER_APPROVED === 'true',
  }
  const operations = {
    'open': openPullRequest,
    'edit': editPullRequest,
    'attach': attachMedia,
    'merge': mergePullRequest,
    'delete-branch': deleteBranch,
  }
  const operation = operations[env.OPERATION]

  if (!operation) {
    throw new Error(`Unknown operation "${env.OPERATION}"`)
  }

  const isBranchOperation = ['open', 'delete-branch'].includes(env.OPERATION)

  if (!isBranchOperation && !/^[1-9]\d*$/.test(input.number)) {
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
