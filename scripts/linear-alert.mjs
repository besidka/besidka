#!/usr/bin/env node

/**
 * Raises, updates or clears one alert issue in Linear, found by its exact
 * title among the team's open issues (BES-616). Scheduled checks use it so
 * that what needs a human lands in Linear, assigned and with a priority,
 * instead of in a GitHub issue nobody opens.
 *
 * - No open issue and a report: creates one in the team's Todo state,
 *   assigned to the owner of the API key, with the given priority. The
 *   create is never retried, so a lost answer cannot make a second issue.
 * - An open issue: replaces its description and adds a comment only when
 *   the report changed (a fingerprint in the description tells), so a check
 *   that runs twice a week does not repeat itself. Fills in the priority
 *   and the assignee only when they are empty, so a triage choice stays.
 * - `--resolve`: comments and moves every open issue with the title to the
 *   team's Done state, duplicates included.
 *
 * The key belongs to the person the alert is for, and Linear sends nobody
 * a notification about their own actions. So after a create or an update
 * the script sets an issue reminder a few minutes ahead: Linear delivers it
 * to the key's owner as an Inbox notification.
 *
 * The team's GitHub issue sync mirrors the issue to besidka/besidka, which
 * is public: never put anything private in an alert.
 *
 * Usage:
 *   LINEAR_API_KEY=lin_api_... node scripts/linear-alert.mjs \
 *     --title "Voice models to review" --body-file report.md [--priority 2]
 *   LINEAR_API_KEY=lin_api_... node scripts/linear-alert.mjs \
 *     --title "Voice models to review" --resolve
 *
 * Environment: LINEAR_API_KEY (required), LINEAR_API_URL, LINEAR_TEAM_KEY
 * (default BES), RUN_URL (linked in the issue; built from the GitHub
 * Actions variables when unset).
 */

/* eslint-disable no-console */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { linearRequest } from './linear-request.mjs'

export const DEFAULT_PRIORITY = 2
export const REMINDER_DELAY_MS = 5 * 60_000
export const FINGERPRINT_PATTERN = /Report fingerprint: `([0-9a-f]{12})`/

const CONTEXT_QUERY = `query($teamKey: String!, $title: String!) {
  viewer { id }
  teams(filter: { key: { eq: $teamKey } }) {
    nodes {
      id
      states { nodes { id name type position } }
    }
  }
  issues(
    first: 10
    orderBy: createdAt
    filter: {
      team: { key: { eq: $teamKey } }
      title: { eq: $title }
      state: { type: { nin: ["completed", "canceled"] } }
    }
  ) {
    nodes { id identifier url description priority assignee { id } }
  }
}`

const CREATE_MUTATION = `mutation($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier url } }
}`

const UPDATE_MUTATION = `mutation($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success issue { identifier url } }
}`

const COMMENT_MUTATION = `mutation($input: CommentCreateInput!) {
  commentCreate(input: $input) { success }
}`

const REMINDER_MUTATION = `mutation($id: String!, $reminderAt: DateTime!) {
  issueReminder(id: $id, reminderAt: $reminderAt) { success }
}`

export function fingerprintReport(body) {
  return createHash('sha256').update(body.trim()).digest('hex').slice(0, 12)
}

export function buildDescription(body, runUrl) {
  const footer = [
    '---',
    '',
    runUrl ? `Last change found by ${runUrl}.` : '',
    `Report fingerprint: \`${fingerprintReport(body)}\``,
  ].filter(Boolean)

  return `${body.trim()}\n\n${footer.join('\n')}\n`
}

export function readFingerprint(description) {
  return description?.match(FINGERPRINT_PATTERN)?.[1] ?? null
}

/**
 * Picks the completed state an alert closes into: the one named Done, or
 * else the first completed state by position.
 */
export function findDoneState(states) {
  const completed = states
    .filter(state => state.type === 'completed')
    .sort((first, second) => first.position - second.position)

  return completed.find(state => state.name === 'Done') ?? completed[0] ?? null
}

/**
 * Picks the state a new alert opens in: the unstarted state named Todo, or
 * else the first unstarted state by position, so it never lands in the
 * Backlog.
 */
export function findTodoState(states) {
  const unstarted = states
    .filter(state => state.type === 'unstarted')
    .sort((first, second) => first.position - second.position)

  return unstarted.find(state => state.name === 'Todo') ?? unstarted[0] ?? null
}

/**
 * Reads `--priority`: Linear's 0 (none) to 4 (low).
 */
export function parsePriority(value) {
  if (value === undefined) {
    return DEFAULT_PRIORITY
  }

  const priority = Number(value)

  if (!Number.isInteger(priority) || priority < 0 || priority > 4) {
    throw new Error(`--priority must be a whole number from 0 to 4, got "${
      value
    }".`)
  }

  return priority
}

/**
 * Decides what to do with the alert. Pure, so the decision table is unit
 * tested without Linear.
 *
 * @returns {'create' | 'update' | 'close' | 'none'}
 */
export function planAlert({ existing, body, resolve }) {
  if (resolve) {
    return existing ? 'close' : 'none'
  }

  if (!existing) {
    return 'create'
  }

  return readFingerprint(existing.description) === fingerprintReport(body)
    ? 'none'
    : 'update'
}

/**
 * Sets a reminder on the issue, which Linear delivers to the key's owner as
 * an Inbox notification. A failure only costs the notification, so it is
 * reported back instead of thrown.
 */
async function remindOwner(request, issueId, now) {
  try {
    await request(REMINDER_MUTATION, {
      id: issueId,
      reminderAt: new Date(now.getTime() + REMINDER_DELAY_MS).toISOString(),
    })

    return true
  } catch {
    return false
  }
}

/**
 * Raises, updates or clears the alert through
 * `request(query, variables, { retry })`. Returns `{ action, issue,
 * reminded }`, where `issue` is `{ identifier, url }` or null when there
 * was nothing to do.
 */
export async function sendLinearAlert({
  request,
  teamKey,
  title,
  body = '',
  priority = DEFAULT_PRIORITY,
  resolve = false,
  runUrl = '',
  now = new Date(),
}) {
  const context = await request(CONTEXT_QUERY, { teamKey, title })
  const team = context.teams.nodes[0]

  if (!team) {
    throw new Error(`Linear has no team with the key "${teamKey}".`)
  }

  const openIssues = context.issues.nodes
  const existing = openIssues[0] ?? null
  const action = planAlert({ existing, body, resolve })

  if (action === 'close') {
    const doneState = findDoneState(team.states.nodes)

    if (!doneState) {
      throw new Error(`Team "${teamKey}" has no completed state.`)
    }

    for (const issue of openIssues) {
      await request(COMMENT_MUTATION, {
        input: {
          issueId: issue.id,
          body: `Nothing to review any more${runUrl ? ` (${runUrl})` : ''}. `
            + 'Closing this alert.',
        },
      })
      await request(UPDATE_MUTATION, {
        id: issue.id,
        input: { stateId: doneState.id },
      })
    }

    return { action, issue: existing, reminded: false }
  }

  if (action === 'create') {
    const todoState = findTodoState(team.states.nodes)
    const result = await request(CREATE_MUTATION, {
      input: {
        teamId: team.id,
        title,
        description: buildDescription(body, runUrl),
        priority,
        assigneeId: context.viewer.id,
        ...(todoState ? { stateId: todoState.id } : {}),
      },
    }, { retry: false })
    const issue = result.issueCreate.issue

    return {
      action,
      issue,
      reminded: await remindOwner(request, issue.id, now),
    }
  }

  if (action === 'none') {
    return { action, issue: existing, reminded: false }
  }

  const input = { description: buildDescription(body, runUrl) }

  if (!existing.priority) {
    input.priority = priority
  }

  if (!existing.assignee) {
    input.assigneeId = context.viewer.id
  }

  await request(UPDATE_MUTATION, { id: existing.id, input })
  await request(COMMENT_MUTATION, {
    input: {
      issueId: existing.id,
      body: `The report changed${runUrl ? ` (${runUrl})` : ''}:\n\n`
        + body.trim(),
    },
  })

  return {
    action,
    issue: existing,
    reminded: await remindOwner(request, existing.id, now),
  }
}

function buildRunUrl() {
  if (process.env.RUN_URL) {
    return process.env.RUN_URL
  }

  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env

  if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_RUN_ID) {
    return ''
  }

  return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/`
    + GITHUB_RUN_ID
}

async function main() {
  const { values } = parseArgs({
    options: {
      'title': { type: 'string' },
      'body-file': { type: 'string' },
      'priority': { type: 'string' },
      'resolve': { type: 'boolean', default: false },
    },
  })

  if (!values.title) {
    console.error('--title is required.')
    process.exit(1)
  }

  const body = values['body-file']
    ? readFileSync(values['body-file'], 'utf8')
    : ''

  if (!values.resolve && !body.trim()) {
    console.error('An alert needs a non-empty --body-file, or --resolve.')
    process.exit(1)
  }

  const apiKey = process.env.LINEAR_API_KEY

  if (!apiKey) {
    console.error('::error::LINEAR_API_KEY is not set, the alert was not sent')
    process.exit(1)
  }

  const apiUrl = process.env.LINEAR_API_URL || 'https://api.linear.app/graphql'
  const result = await sendLinearAlert({
    request: (query, variables, { retry = true } = {}) => {
      return linearRequest({ apiUrl, apiKey, query, variables, retry })
    },
    teamKey: process.env.LINEAR_TEAM_KEY || 'BES',
    title: values.title,
    body,
    priority: parsePriority(values.priority),
    resolve: values.resolve,
    runUrl: buildRunUrl(),
  })

  const where = result.issue
    ? ` ${result.issue.identifier} ${result.issue.url}`
    : ''

  console.log(`Linear alert "${values.title}": ${result.action}${where}`)

  if (['create', 'update'].includes(result.action) && !result.reminded) {
    console.log('::warning::The Linear reminder was not set, so the alert '
      + 'may not notify anyone.')
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    await main()
  } catch (exception) {
    console.error(`::error::Linear alert failed: ${exception.message}`)
    process.exit(1)
  }
}
