#!/usr/bin/env node
/**
 * Decides what the daily drift watchdog
 * (.github/workflows/models-drift-watchdog.yml) does for one watched
 * workflow from its matrix. GitHub silently skips scheduled runs now and
 * then, and a workflow that never started cannot report that it did not
 * run, so the watchdog looks at the age of its newest runs.
 *
 * `lastRunAt` is the ISO start time of the newest run of the watched
 * workflow that completed and was not canceled, whatever its conclusion; it
 * decides whether to start a run. `lastSuccessAt` is the ISO start time of
 * the newest run that succeeded; it decides the alert and the resolution, so
 * a workflow that runs but fails every time still alerts. An empty or
 * unreadable value means no such run. A re-run counts from when it started
 * again, not from when the run was first created.
 *
 * As a CLI it reads LAST_RUN_AT, LAST_SUCCESS_AT and NOW (defaults to the
 * current time) from environment variables and appends the result to
 * $GITHUB_OUTPUT.
 */

import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const DISPATCH_AFTER_HOURS = 100
export const ALERT_AFTER_HOURS = 192

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000

function ageInHours(from, nowTime) {
  const fromTime = Date.parse(from ?? '')

  if (Number.isNaN(fromTime) || Number.isNaN(nowTime)) {
    return null
  }

  return (nowTime - fromTime) / MILLISECONDS_PER_HOUR
}

function roundHours(hours) {
  return hours === null ? null : Math.round(hours * 10) / 10
}

/**
 * @param {object} input
 * @param {string} input.lastRunAt ISO time of the newest completed run
 * @param {string} input.lastSuccessAt ISO time of the newest successful run
 * @param {string} input.now ISO time of this watchdog run
 */
export function decideDriftWatchdog({ lastRunAt, lastSuccessAt, now }) {
  const nowTime = Date.parse(now ?? '')
  const runAge = ageInHours(lastRunAt, nowTime)
  const successAge = ageInHours(lastSuccessAt, nowTime)

  return {
    ageHours: roundHours(runAge),
    successAgeHours: roundHours(successAge),
    dispatch: runAge === null || runAge > DISPATCH_AFTER_HOURS,
    alert: successAge === null || successAge > ALERT_AFTER_HOURS,
    resolved: successAge !== null && successAge <= DISPATCH_AFTER_HOURS,
  }
}

function main() {
  const decision = decideDriftWatchdog({
    lastRunAt: process.env.LAST_RUN_AT ?? '',
    lastSuccessAt: process.env.LAST_SUCCESS_AT ?? '',
    now: process.env.NOW || new Date().toISOString(),
  })
  const lines = [
    `age_hours=${decision.ageHours ?? 'unknown'}`,
    `success_age_hours=${decision.successAgeHours ?? 'unknown'}`,
    `dispatch=${decision.dispatch}`,
    `alert=${decision.alert}`,
    `resolved=${decision.resolved}`,
  ]

  console.log(lines.join('\n'))

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
