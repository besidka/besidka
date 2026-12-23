#!/usr/bin/env node

/**
 * Gives a cloud session a signed-in browser state for a preview, as the
 * preview test account, without the owner's computer (BES-662). The "Preview
 * sign-in" workflow signs in and returns the session encrypted to a key that
 * exists only in this process.
 *
 * Usage:
 *   node scripts/preview-sign-in.mjs <pull request number>
 *   node scripts/preview-sign-in.mjs preview     the long-lived preview (main)
 *   node scripts/preview-sign-in.mjs sign-out    end the session, delete files
 *
 * Writes two files that only this user can read, outside the repository, and
 * prints their paths:
 *   <host>.json         Playwright: browser.newContext({ storageState: path })
 *   <host>.cookies.txt  curl: --cookie path
 *
 * The session is reused while it works, so a second call for another pull
 * request starts no workflow. It ends after one day with these files, but a
 * copy of the session cookie can be kept alive until sign-out: always sign out
 * after the check. The account holds real connected data: never print, copy or
 * attach the files, and never capture that data.
 * Sign-out reaches every preview host within about a minute (KV read cache).
 */

/* eslint-disable no-console */

import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  ANNOTATION_TITLE,
  PREVIEW_ORIGIN,
  exportPublicKey,
  openSession,
} from './ci/preview-sign-in.mjs'
import { readMessages, runWorkflow } from './pr.mjs'

const WORKFLOW = 'preview-sign-in.yml'
const DIRECTORY = join(homedir(), '.cache', 'besidka-preview')
const SESSION_FILE = join(DIRECTORY, 'session.json')

export function resolveHost(target) {
  const previewHost = new URL(PREVIEW_ORIGIN).host

  if (target === 'preview') {
    return previewHost
  }

  if (!/^[1-9]\d*$/.test(target ?? '')) {
    throw new Error(
      'Usage: node scripts/preview-sign-in.mjs '
      + '<pull request number>|preview|sign-out',
    )
  }

  return previewHost.replace(/^preview-/, `pr-${target}-`)
}

export function createStorageState(session, host) {
  return {
    cookies: session.cookies.map(({ name, value }) => ({
      name,
      value,
      domain: host,
      path: '/',
      expires: -1,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    })),
    origins: [],
  }
}

export function createCookieFile(session, host) {
  const lines = session.cookies.map(({ name, value }) => {
    return [`#HttpOnly_${host}`, 'FALSE', '/', 'TRUE', '0', name, value]
      .join('\t')
  })

  return `# Netscape HTTP Cookie File\n${lines.join('\n')}\n`
}

function writePrivate(name, content) {
  const path = join(DIRECTORY, name)

  mkdirSync(DIRECTORY, { recursive: true, mode: 0o700 })
  rmSync(path, { force: true })
  writeFileSync(path, content, { mode: 0o600 })

  return path
}

function readSavedSession() {
  try {
    return JSON.parse(readFileSync(SESSION_FILE, 'utf8'))
  } catch {
    return null
  }
}

function callPreview(session, path, ...options) {
  const cookie = session.cookies
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ')

  return execFileSync('curl', [
    '--silent', '--show-error', '--fail', '--max-time', '20',
    '--config', '-', '--header', `Origin: ${PREVIEW_ORIGIN}`,
    ...options, `${PREVIEW_ORIGIN}/api/auth${path}`,
  ], { encoding: 'utf8', input: `header = "Cookie: ${cookie}"\n` })
}

function assertDeployed(host) {
  const status = execFileSync('curl', [
    '--silent', '--show-error', '--max-time', '20', '--output', '/dev/null',
    '--write-out', '%{http_code}', `https://${host}/api/auth/get-session`,
  ], { encoding: 'utf8' })

  if (status !== '200') {
    throw new Error(
      `https://${host} answered ${status}: the pull request has no preview. `
      + 'Wait for its "Preview Deploy" check, or use a pull request that is '
      + 'open and changes the app',
    )
  }
}

function isActive(session) {
  const answer = callPreview(session, '/get-session?disableCookieCache=true')

  return Boolean(JSON.parse(answer)?.user)
}

async function requestSession() {
  const keys = generateKeyPairSync('x25519')
  const { runId, conclusion } = await runWorkflow(
    { 'public-key': exportPublicKey(keys.publicKey) },
    WORKFLOW,
  )
  const messages = readMessages(runId, ANNOTATION_TITLE)

  if (conclusion !== 'success' || messages.length !== 1) {
    throw new Error(
      `Preview sign-in ended with ${conclusion}: ${messages.join(' ')}`,
    )
  }

  return openSession(messages[0], keys)
}

function signOut() {
  const session = readSavedSession()

  if (session && isActive(session)) {
    callPreview(
      session,
      '/sign-out',
      '--header', 'Content-Type: application/json',
      '--data', '{}',
    )
  }

  rmSync(DIRECTORY, { recursive: true, force: true })
  console.log('Signed out')
}

async function main() {
  const target = process.argv[2]

  if (target === 'sign-out') {
    signOut()

    return
  }

  const host = resolveHost(target)

  assertDeployed(host)

  let session = readSavedSession()

  if (!session || !isActive(session)) {
    session = await requestSession()
    writePrivate('session.json', JSON.stringify(session))
  }

  const state = JSON.stringify(createStorageState(session, host))

  console.log(`Signed in to https://${host} until ${session.expiresAt}`)
  console.log(`Playwright: ${writePrivate(`${host}.json`, state)}`)
  console.log(`curl: ${writePrivate(
    `${host}.cookies.txt`,
    createCookieFile(session, host),
  )}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main()
  } catch (exception) {
    console.error(exception.stderr || exception.message)
    process.exit(1)
  }
}
