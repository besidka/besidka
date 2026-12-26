import { execFileSync } from 'node:child_process'
import type { Page } from '@playwright/test'

const WRITE_ATTEMPTS = 4

/**
 * Writes to the local D1 file from its own process while the server runs.
 * The local D1 never waits for a lock: it fails with `SQLITE_BUSY` when the
 * server writes at the same moment, so the command runs again. The same can
 * happen to a request of the server, so keep these writes rare.
 */
export function writeToLocalDatabase(command: string) {
  const wranglerArguments = [
    'exec',
    'wrangler',
    'd1',
    'execute',
    'DB',
    '--local',
    '--command',
    command,
  ]

  for (let attempt = 1; attempt < WRITE_ATTEMPTS; attempt++) {
    try {
      execFileSync('pnpm', wranglerArguments, { stdio: 'ignore' })

      return
    } catch {
      continue
    }
  }

  execFileSync('pnpm', wranglerArguments, { stdio: 'pipe' })
}

/**
 * The shared admin signs in from many specs. Only the first one has to write.
 */
export async function ensureEmailVerified(page: Page, email: string) {
  const response = await page.request.get('/api/auth/get-session')
  const session = await response.json()

  if (session.user.emailVerified) {
    return
  }

  writeToLocalDatabase(
    `update users set email_verified = 1 where email = '${email}'`,
  )
}
