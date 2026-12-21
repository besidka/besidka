#!/usr/bin/env node

/**
 * Finds tool attribution lines in commits and pull requests. The owner does
 * not allow them anywhere in this repository (BES-645).
 *
 * Usage:
 *   node scripts/ci/attribution.mjs --commit-msg <file>
 *     The husky `commit-msg` hook: checks the message and the author of the
 *     commit that is being made.
 *   node scripts/ci/attribution.mjs --pull-request <number>
 *     The "PR check" CI job: checks every commit of the pull request, its
 *     title and its body. Needs `GH_TOKEN` and `GITHUB_REPOSITORY`. A body
 *     written by a bot is skipped, because Dependabot quotes the commit lists
 *     of other projects there.
 *
 * Exit code 1 when an attribution line or a tool author is found.
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export const ATTRIBUTION_PATTERNS = [
  /^\s*co-authored-by:.*\b(?:claude|anthropic)\b/i,
  /^\s*claude-session:/i,
  /https?:\/\/claude\.ai\/code\/\S/i,
  /(?<![a-z])generated (?:with|by) \[?claude code\b/i,
  /<!--\s*claude-[\w-]*attribution/i,
]

const TOOL_EMAIL_PATTERN
  = /@anthropic\.com$|^(?:\d+\+)?claude(?:\[bot\])?@users\.noreply\.github\.com$/i
const COMMITS_PER_PAGE = 100

export function findAttribution(text) {
  return (text ?? '').split(/\r?\n/).filter((line) => {
    return ATTRIBUTION_PATTERNS.some(pattern => pattern.test(line))
  })
}

/**
 * Removes attribution lines, and the horizontal rule that a removed footer
 * leaves at the end of the text.
 */
export function stripAttribution(text) {
  const lines = (text ?? '').split(/\r?\n/)
  const attribution = new Set(findAttribution(text))

  if (!attribution.size) {
    return text ?? ''
  }

  return lines
    .filter(line => !attribution.has(line))
    .join('\n')
    .replace(/(?:\n\s*-{3,}\s*|\s)+$/, '')
    .trimStart()
}

export function isToolEmail(email) {
  return TOOL_EMAIL_PATTERN.test((email ?? '').trim())
}

export function checkCommit({ sha, message, authorEmail, committerEmail }) {
  const label = sha ? `Commit ${sha.slice(0, 7)}` : 'The commit'
  const problems = findAttribution(message).map((line) => {
    return `${label} has an attribution line: ${line.trim()}`
  })

  if (isToolEmail(authorEmail) || isToolEmail(committerEmail)) {
    problems.push(`${label} is made with a tool identity, not a person's`)
  }

  return problems
}

export function checkPullRequest({ title, body, authorType, commits }) {
  const problems = commits.flatMap(checkCommit)
  const text = authorType === 'Bot' ? title : `${title}\n${body ?? ''}`

  for (const line of findAttribution(text)) {
    problems.push(
      `The pull request text has an attribution line: ${line.trim()}`,
    )
  }

  return problems
}

function ghApi(path) {
  return JSON.parse(execFileSync('gh', ['api', path], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }))
}

function readPullRequest(number) {
  const repository = process.env.GITHUB_REPOSITORY
  const pullRequest = ghApi(`repos/${repository}/pulls/${number}`)
  const commits = []

  for (let page = 1; ; page++) {
    const batch = ghApi(
      `repos/${repository}/pulls/${number}/commits`
      + `?per_page=${COMMITS_PER_PAGE}&page=${page}`,
    )

    commits.push(...batch)

    if (batch.length < COMMITS_PER_PAGE) {
      break
    }
  }

  return {
    title: pullRequest.title,
    body: pullRequest.body,
    authorType: pullRequest.user?.type,
    commits: commits.map(({ sha, commit }) => {
      return {
        sha,
        message: commit.message,
        authorEmail: commit.author?.email,
        committerEmail: commit.committer?.email,
      }
    }),
  }
}

function readPendingCommit(file) {
  const identity = (variable) => {
    const value = execFileSync('git', ['var', variable], { encoding: 'utf8' })

    return value.match(/<([^>]*)>/)?.[1] ?? ''
  }

  return {
    message: readFileSync(file, 'utf8'),
    authorEmail: identity('GIT_AUTHOR_IDENT'),
    committerEmail: identity('GIT_COMMITTER_IDENT'),
  }
}

function main() {
  const [mode, value] = process.argv.slice(2)
  let problems

  if (mode === '--commit-msg' && value) {
    problems = checkCommit(readPendingCommit(value))
  } else if (mode === '--pull-request' && value) {
    problems = checkPullRequest(readPullRequest(value))
  } else {
    console.error(
      'Usage: attribution.mjs --commit-msg <file> | --pull-request <number>',
    )
    process.exit(2)
  }

  if (!problems.length) {
    return
  }

  for (const problem of problems) {
    console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem)
  }

  console.error(
    'Remove the line, or set the git identity of the person who owns the '
    + 'change: git config user.name / user.email.',
  )
  process.exit(1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
}
