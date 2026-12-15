#!/usr/bin/env node
/**
 * Decides what the daily drift watchdog
 * (.github/workflows/models-drift-watchdog.yml) does for one watched
 * workflow from its matrix. GitHub silently skips scheduled runs now and
 * then, and a workflow that never started cannot report that it did not
 * run, so the watchdog looks at the age of its newest run.
 *
 * `lastRunAt` is the ISO time of the newest run of the watched workflow that
 * completed and was not canceled; an empty or unreadable value means no such
 * run.
 *
 * As a CLI it reads LAST_RUN_AT and NOW (defaults to the current time) from
 * environment variables and appends the result to $GITHUB_OUTPUT.
 */

import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const DISPATCH_AFTER_HOURS = 100
export const ALERT_AFTER_HOURS = 192

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000

/**
 * @param {object} input
 * @param {string} input.lastRunAt ISO time of the newest counted run
 * @param {string} input.now ISO time of this watchdog run
 */
export function decideDriftWatchdog({ lastRunAt, now }) {
  const lastRunTime = Date.parse(lastRunAt ?? '')
  const nowTime = Date.parse(now ?? '')

  if (Number.isNaN(lastRunTime) || Number.isNaN(nowTime)) {
    return {
      ageHours: null,
      dispatch: true,
      alert: true,
      resolved: false,
    }
  }

  const ageHours = (nowTime - lastRunTime) / MILLISECONDS_PER_HOUR

  return {
    ageHours: Math.round(ageHours * 10) / 10,
    dispatch: ageHours > DISPATCH_AFTER_HOURS,
    alert: ageHours > ALERT_AFTER_HOURS,
    resolved: ageHours <= DISPATCH_AFTER_HOURS,
  }
}

function main() {
  const decision = decideDriftWatchdog({
    lastRunAt: process.env.LAST_RUN_AT ?? '',
    now: process.env.NOW || new Date().toISOString(),
  })
  const lines = [
    `age_hours=${decision.ageHours ?? 'unknown'}`,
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
