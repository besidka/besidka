#!/usr/bin/env node

/**
 * Keeps the Publish button of Nuxt Studio working while `main` accepts pull
 * requests only (BES-645). Runs in `.github/workflows/studio-publish.yml`.
 *
 * Studio commits to the branch `content/studio`.
 *
 * - `publish` runs on that commit: it opens a pull request through PR Ops, or
 *   uses the open one, waits for the checks and merges it through PR Ops. The
 *   merge rules are the ones of every pull request, so a legal page still waits
 *   for the owner. A change outside the folders that Studio writes is code, so
 *   its pull request stays open for a review.
 * - `sync` runs after each merge into `main` and moves the branch to `main`.
 *   It never moves a branch that has a change which is not merged yet.
 *
 * Env: GH_TOKEN, GITHUB_REPOSITORY and, for `publish`, HEAD_SHA.
 */

/* eslint-disable no-console */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { STATUS_CONTEXT } from './merge-gate.mjs'
import {
  api,
  assertChecks,
  assertNoRunningDeploy,
  assertTitle,
  readChecks,
  STUDIO_BRANCH,
} from './pr-ops.mjs'

const DEFAULT_TITLE = 'content: publish changes from Studio'
const BODY = `### Linked issue

None. Published from Nuxt Studio.

### Sign-in critical dependencies

- [x] This PR does not upgrade \`better-auth\`, \`@better-auth/*\`, \`nuxt\`, \`nitropack\`, \`h3\` or \`wrangler\`.

### Description

Content edited in Nuxt Studio. The "Studio Publish" workflow opened this pull request and merges it when the checks are green. A change of a legal page is not merged automatically: it needs its text hash and the owner's approval. See \`docs/landing-studio.md\`.
`
// Text and media only: a script or a page in `public/` is code too.
const CONTENT_PATH = /^content\/.+\.(?:md|ya?ml|json|csv)$/i
const MEDIA_PATH
  = /^public\/.+\.(?:avif|gif|jpe?g|png|svg|webp|mp3|mp4|webm|vtt|pdf)$/i
// GitHub lists at most 300 files in a comparison.
const MAX_FILES = 300
const MAX_MERGE_ATTEMPTS = 3
const POLL_INTERVAL_MS = 60_000
const TIMEOUT_MS = 110 * 60_000

/**
 * The first line of the commit, when it is a valid title.
 */
export function pullRequestTitle(commitMessage) {
  const subject = commitMessage.split('\n')[0].trim()

  try {
    assertTitle(subject)

    return subject
  } catch {
    return DEFAULT_TITLE
  }
}

/**
 * The changed paths that Studio does not write. `files` is the list of a
 * GitHub comparison.
 */
export function findForeignPaths(files) {
  if (files.length >= MAX_FILES) {
    return [`${MAX_FILES} files or more`]
  }

  return files
    .flatMap(file => [file.filename, file.previous_filename])
    .filter((path) => {
      return path && !CONTENT_PATH.test(path) && !MEDIA_PATH.test(path)
    })
}

/**
 * What to do with the pull request now: `merge`, `wait`, or stop with the
 * reason. `blocker` is why it cannot merge yet, or null.
 */
export function nextStep({ pull, headSha, branchSha, hasFailed, blocker }) {
  if (pull.state !== 'open') {
    return { action: 'stop', reason: 'the pull request is closed' }
  }

  if (branchSha !== headSha) {
    return { action: 'stop', reason: 'a newer Publish takes over' }
  }

  if (pull.head.sha !== headSha) {
    return { action: 'wait', reason: 'GitHub has not updated it yet' }
  }

  if (pull.mergeable === false) {
    return { action: 'fail', reason: 'it conflicts with main' }
  }

  if (hasFailed) {
    return { action: 'fail', reason: blocker }
  }

  return blocker
    ? { action: 'wait', reason: blocker }
    : { action: 'merge' }
}

/**
 * How `sync` moves the branch. After a squash merge the branch is not an
 * ancestor of `main`, so its head is compared with the merged pull request.
 */
export function planSync({ studioSha, isAncestor, pulls }) {
  if (!studioSha) {
    return 'create'
  }

  if (isAncestor) {
    return 'move'
  }

  const isMerged = pulls.some((pull) => {
    return pull.merged_at && pull.head.sha === studioSha
  })
  const isOpen = pulls.some(pull => pull.state === 'open')

  return isMerged && !isOpen ? 'move' : 'keep'
}

function run(command, ...args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}

function prCommand(...args) {
  const client = fileURLToPath(new URL('../pr.mjs', import.meta.url))
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [client, ...args],
    { encoding: 'utf8' },
  )

  console.log(stdout)

  if (status !== 0) {
    throw new Error(`${stdout}\n${stderr}`.trim())
  }
}

function listPulls(repository, state) {
  const [owner] = repository.split('/')

  return api(
    `repos/${repository}/pulls?state=${state}&base=main`
    + `&head=${owner}:${STUDIO_BRANCH}&sort=updated&direction=desc`
    + '&per_page=100',
  )
}

function openPullRequest(repository, headSha) {
  const { commit } = api(`repos/${repository}/commits/${headSha}`)
  const file = join(mkdtempSync(join(tmpdir(), 'studio-')), 'body.md')

  writeFileSync(file, BODY)

  try {
    prCommand(
      'open',
      '--branch', STUDIO_BRANCH,
      '--title', pullRequestTitle(commit.message),
      '--body-file', file,
    )
  } catch (exception) {
    // The run of an earlier Publish can open it first and then be canceled.
    const [pull] = listPulls(repository, 'open')

    if (!pull) {
      throw exception
    }

    return pull
  }

  return listPulls(repository, 'open')[0]
}

/**
 * True when a required check ended red, so waiting longer changes nothing.
 */
export function hasFailedCheck({ statuses, checkRuns }) {
  const ci = statuses.find(status => status.context === STATUS_CONTEXT)
  const [prCheck] = checkRuns
    .filter(checkRun => checkRun.name === 'PR check')
    .sort((first, second) => second.id - first.id)

  return ['failure', 'error'].includes(ci?.state)
    || prCheck?.conclusion === 'failure'
}

function readBlocker(repository, headSha) {
  const checks = readChecks(repository, headSha)
  const hasFailed = hasFailedCheck(checks)

  try {
    assertChecks(checks)
    assertNoRunningDeploy(repository)

    return { hasFailed, blocker: null }
  } catch (exception) {
    return { hasFailed, blocker: exception.message }
  }
}

function readBranchHead(repository) {
  return api(`repos/${repository}/git/ref/heads/${STUDIO_BRANCH}`).object.sha
}

async function publish(repository, headSha) {
  const { files } = api(
    `repos/${repository}/compare/main...${headSha}`,
  )

  if (!files.length) {
    console.log('Nothing to publish: the branch has no change')

    return
  }

  const { number } = listPulls(repository, 'open')[0]
    ?? openPullRequest(repository, headSha)
  const foreignPaths = findForeignPaths(files)

  if (foreignPaths.length) {
    throw new Error(
      `#${number} needs a review and a merge by hand, because it changes more `
      + `than content: ${foreignPaths.join(', ')}`,
    )
  }

  const deadline = Date.now() + TIMEOUT_MS
  let lastReason = ''
  let mergeAttempts = 0

  while (Date.now() < deadline) {
    const pull = api(`repos/${repository}/pulls/${number}`)
    const step = nextStep({
      pull,
      headSha,
      branchSha: readBranchHead(repository),
      ...readBlocker(repository, headSha),
    })

    if (step.action === 'merge') {
      mergeAttempts++

      try {
        prCommand('merge', String(number), '--sha', headSha)

        return
      } catch (exception) {
        // Another merge can start a deploy after the check above.
        if (mergeAttempts === MAX_MERGE_ATTEMPTS) {
          throw exception
        }

        step.reason = exception.message
      }
    }

    if (step.action === 'fail') {
      throw new Error(`#${number} cannot merge: ${step.reason}`)
    }

    if (step.reason !== lastReason) {
      console.log(`#${number}: ${step.reason}`)
      lastReason = step.reason
    }

    if (step.action === 'stop') {
      return
    }

    await sleep(POLL_INTERVAL_MS)
  }

  throw new Error(`#${number} was not ready in time: ${lastReason}`)
}

function sync(repository) {
  const ref = `refs/heads/${STUDIO_BRANCH}`
  const mainSha = run('git', 'rev-parse', 'HEAD').trim()
  const studioSha = run('git', 'ls-remote', 'origin', ref).split('\t')[0]
  let isAncestor = false

  if (studioSha) {
    run('git', 'fetch', '--quiet', 'origin', studioSha)
    isAncestor = run('git', 'merge-base', mainSha, studioSha)
      .trim() === studioSha
  }

  const plan = planSync({
    studioSha,
    isAncestor,
    pulls: listPulls(repository, 'all'),
  })

  console.log(`${STUDIO_BRANCH} at ${studioSha || 'nothing'}: ${plan}`)

  if (plan !== 'keep') {
    run(
      'git', 'push', `--force-with-lease=${ref}:${studioSha}`,
      'origin', `${mainSha}:${ref}`,
    )
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [operation] = process.argv.slice(2)
  const { GITHUB_REPOSITORY: repository, HEAD_SHA: headSha } = process.env

  try {
    if (operation === 'publish') {
      await publish(repository, headSha)
    } else if (operation === 'sync') {
      sync(repository)
    } else {
      throw new Error('Usage: studio-publish.mjs publish|sync')
    }
  } catch (exception) {
    console.log(
      `::error title=Studio Publish::${exception.message}`
        .replace(/\r?\n/g, '%0A'),
    )
    process.exit(1)
  }
}
