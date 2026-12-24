#!/usr/bin/env node

/**
 * Sets the `CI` commit status that the ruleset of `main` requires (BES-645).
 *
 * `preview-build.yml` and `scripts-check.yml` have path filters, so a
 * documentation pull request never starts them, and a required check that
 * never reports blocks the merge forever. This status always reports: it is
 * green when every workflow that the changed files need has passed on the head
 * commit, and pending or red otherwise.
 *
 * Usage:
 *   node scripts/ci/merge-gate.mjs --pull-request <number>
 *   node scripts/ci/merge-gate.mjs --sha <head sha>
 *
 * Env: GH_TOKEN (statuses: write, actions: read, pull-requests: read) and
 * GITHUB_REPOSITORY.
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  areAllPathsIgnored,
  globToRegExp,
} from './resolve-preview-build-source.mjs'

export const STATUS_CONTEXT = 'CI'
export const SCRIPTS_CHECK_PATHS = [
  'scripts/**',
  'tests/unit/scripts/**',
  'tests/unit/providers/**',
  'tests/unit/workflows/**',
  '.github/workflows/**',
  '.github/actions/**',
  '.claude/rules/**',
  'AGENTS.md',
]

const SCRIPTS_CHECK_MATCHERS = SCRIPTS_CHECK_PATHS.map(globToRegExp)
const PAGE_SIZE = 100
const FINAL_JOBS = {
  'preview-build.yml': ['Summary', 'Reuse previous build'],
  'scripts-check.yml': ['Lint & test scripts'],
}

export function requiredWorkflows(paths) {
  const workflows = []

  if (!areAllPathsIgnored(paths)) {
    workflows.push('preview-build.yml')
  }

  if (paths.some(path => SCRIPTS_CHECK_MATCHERS.some(m => m.test(path)))) {
    workflows.push('scripts-check.yml')
  }

  return workflows
}

/**
 * State of one workflow on the head commit. A run whose jobs were all skipped
 * (a lower layer of a stacked pull request) can still report success, so the
 * job that ends the workflow must have succeeded too.
 */
export function workflowState(workflow, run, jobs = []) {
  if (!run || run.status !== 'completed') {
    return 'pending'
  }

  if (run.conclusion !== 'success' && run.conclusion !== 'skipped') {
    return 'failure'
  }

  const hasFinished = jobs.some((job) => {
    return FINAL_JOBS[workflow].includes(job.name)
      && job.conclusion === 'success'
  })

  return hasFinished ? 'success' : 'pending'
}

export function resolveStatus(states) {
  const entries = Object.entries(states)
  const inState = state => entries
    .filter(([, value]) => value === state)
    .map(([workflow]) => workflow)
    .join(', ')

  if (!entries.length) {
    return { state: 'success', description: 'No build or tests needed' }
  }

  if (inState('failure')) {
    return { state: 'failure', description: `Failed: ${inState('failure')}` }
  }

  if (inState('pending')) {
    return {
      state: 'pending',
      description: `Waiting for: ${inState('pending')}`,
    }
  }

  return { state: 'success', description: `Passed: ${inState('success')}` }
}

function ghApi(...args) {
  return JSON.parse(execFileSync('gh', ['api', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }))
}

function listChangedPaths(repository, number) {
  const paths = []

  for (let page = 1; ; page++) {
    const files = ghApi(
      `repos/${repository}/pulls/${number}/files`
      + `?per_page=${PAGE_SIZE}&page=${page}`,
    )

    paths.push(...files.flatMap((file) => {
      return file.previous_filename
        ? [file.filename, file.previous_filename]
        : [file.filename]
    }))

    if (files.length < PAGE_SIZE) {
      return paths
    }
  }
}

function readWorkflowState(repository, workflow, sha) {
  const { workflow_runs: runs } = ghApi(
    `repos/${repository}/actions/workflows/${workflow}/runs`
    + `?head_sha=${sha}&event=pull_request&per_page=1`,
  )
  const run = runs[0]
  const isDone = run?.status === 'completed'
  const jobs = isDone
    ? ghApi(
      `repos/${repository}/actions/runs/${run.id}/jobs?per_page=${PAGE_SIZE}`,
    ).jobs
    : []

  return workflowState(workflow, run, jobs)
}

function findPullRequests(repository, mode, value) {
  if (mode === '--pull-request') {
    return [ghApi(`repos/${repository}/pulls/${value}`)]
  }

  return ghApi(`repos/${repository}/commits/${value}/pulls`).filter((pull) => {
    return pull.state === 'open'
      && pull.head.sha === value
      && pull.base.ref === 'main'
  })
}

function main() {
  const [mode, value] = process.argv.slice(2)
  const repository = process.env.GITHUB_REPOSITORY

  if (!['--pull-request', '--sha'].includes(mode) || !value) {
    console.error('Usage: merge-gate.mjs --pull-request <number> | --sha <sha>')
    process.exit(2)
  }

  for (const pull of findPullRequests(repository, mode, value)) {
    const paths = listChangedPaths(repository, pull.number)
    const states = Object.fromEntries(
      requiredWorkflows(paths).map((workflow) => {
        return [
          workflow,
          readWorkflowState(repository, workflow, pull.head.sha),
        ]
      }),
    )
    const { state, description } = resolveStatus(states)

    ghApi(
      `repos/${repository}/statuses/${pull.head.sha}`,
      '-f', `state=${state}`,
      '-f', `context=${STATUS_CONTEXT}`,
      '-f', `description=${description}`,
    )
    console.log(`#${pull.number} ${pull.head.sha}: ${state}, ${description}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
}
