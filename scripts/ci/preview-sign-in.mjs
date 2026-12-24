#!/usr/bin/env node

/**
 * Signs in to the long-lived preview with the preview test account and prints
 * the session, encrypted to the one-time key of whoever started the run
 * (BES-662). Runs in the "Preview sign-in" workflow.
 *
 * - The password and the TOTP code go only to `PREVIEW_ORIGIN`, a constant.
 *   That host runs `main`, so code of an open pull request never sees them.
 *   All previews share the auth secret, D1 and KV, so the session also works
 *   on every `pr-<n>` host. Production has its own D1 and KV, where the
 *   session does not exist.
 * - Logs and annotations of this public repository are readable by anyone, so
 *   the session leaves the run only encrypted, and an error names only the
 *   step, the status and the Better Auth error code.
 *
 * Env: PREVIEW_TEST_EMAIL, PREVIEW_TEST_PASSWORD, PREVIEW_TEST_TOTP_SECRET
 * (base32 or an `otpauth://` URI), SESSION_PUBLIC_KEY.
 */

/* eslint-disable no-console */

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from 'node:crypto'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export const PREVIEW_ORIGIN = 'https://preview-besidka.chernenko.workers.dev'
export const ANNOTATION_TITLE = 'Preview sign-in'

const KEY_CONTEXT = 'besidka-preview-sign-in-v1'
const PUBLIC_KEY_PATTERN = /^[\w-]{59}$/
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TOTP_PERIOD_MS = 30_000
const REQUEST_TIMEOUT_MS = 15_000
const SESSION_COOKIES = /\.(session_token|dont_remember)$/

export function exportPublicKey(publicKey) {
  return publicKey.export({ format: 'der', type: 'spki' })
    .toString('base64url')
}

export function readPublicKey(value) {
  if (!PUBLIC_KEY_PATTERN.test(value ?? '')) {
    throw new Error('The public key is not an X25519 key')
  }

  const publicKey = createPublicKey({
    key: Buffer.from(value, 'base64url'),
    format: 'der',
    type: 'spki',
  })

  if (publicKey.asymmetricKeyType !== 'x25519') {
    throw new Error('The public key is not an X25519 key')
  }

  return publicKey
}

function deriveKey(privateKey, publicKey, senderKey, recipientKey) {
  return Buffer.from(hkdfSync(
    'sha256',
    diffieHellman({ privateKey, publicKey }),
    `${senderKey}.${recipientKey}`,
    KEY_CONTEXT,
    32,
  ))
}

export function sealSession(session, recipientKey) {
  const recipient = readPublicKey(recipientKey)
  const sender = generateKeyPairSync('x25519')
  const senderKey = exportPublicKey(sender.publicKey)
  const key = deriveKey(sender.privateKey, recipient, senderKey, recipientKey)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(session), 'utf8'),
    cipher.final(),
  ])

  return [senderKey, iv, encrypted, cipher.getAuthTag()].map((part) => {
    return typeof part === 'string' ? part : part.toString('base64url')
  }).join('.')
}

export function openSession(sealed, { privateKey, publicKey }) {
  const [senderKey, iv, encrypted, tag] = sealed.split('.')
  const key = deriveKey(
    privateKey,
    readPublicKey(senderKey),
    senderKey,
    exportPublicKey(publicKey),
  )
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'base64url'),
    { authTagLength: 16 },
  )

  decipher.setAuthTag(Buffer.from(tag, 'base64url'))

  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64url')),
    decipher.final(),
  ]).toString('utf8'))
}

function decodeBase32(value) {
  const bits = [...value.toUpperCase().replace(/[\s=-]/g, '')]
    .map((character) => {
      const index = BASE32_ALPHABET.indexOf(character)

      if (index < 0) {
        throw new Error('PREVIEW_TEST_TOTP_SECRET is not base32')
      }

      return index.toString(2).padStart(5, '0')
    })
    .join('')

  return Buffer.from(
    (bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)),
  )
}

export function createTotpCode(secret, now = Date.now()) {
  const base32 = secret.startsWith('otpauth://')
    ? new URL(secret).searchParams.get('secret')
    : secret

  if (!base32) {
    throw new Error('PREVIEW_TEST_TOTP_SECRET has no secret')
  }

  const counter = Buffer.alloc(8)

  counter.writeBigUInt64BE(BigInt(Math.floor(now / TOTP_PERIOD_MS)))

  const digest = createHmac('sha1', decodeBase32(base32))
    .update(counter)
    .digest()
  const offset = digest.at(-1) & 0xf
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000

  return String(code).padStart(6, '0')
}

function updateCookies(cookies, response) {
  for (const header of response.headers.getSetCookie()) {
    const [pair, ...attributes] = header.split(';')
    const separator = pair.indexOf('=')
    const name = pair.slice(0, separator).trim()
    const value = pair.slice(separator + 1)
    const isExpired = !value || attributes.some((attribute) => {
      return /^\s*max-age=0\s*$/i.test(attribute)
    })

    if (isExpired) {
      cookies.delete(name)
    } else {
      cookies.set(name, value)
    }
  }
}

async function readJson(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function request(step, path, cookies, body) {
  const response = await fetch(`${PREVIEW_ORIGIN}/api/auth${path}`, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'origin': PREVIEW_ORIGIN,
      'user-agent': 'besidka-preview-sign-in',
      'cookie': [...cookies].map(pair => pair.join('=')).join('; '),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const answer = await readJson(response)

  if (!response.ok) {
    const code = /^[A-Z_]{1,60}$/.test(answer?.code) ? ` ${answer.code}` : ''

    throw new Error(`${step} answered ${response.status}${code}`)
  }

  updateCookies(cookies, response)

  return answer
}

/**
 * The normal sign-in of the app. `rememberMe: false` makes the session end
 * after one day instead of seven, as long as `dont_remember` is sent with it.
 */
export async function signIn({ email, password, totpSecret }) {
  const cookies = new Map()

  const answer = await request('Sign-in', '/sign-in/email', cookies, {
    email,
    password,
    rememberMe: false,
  })

  if (answer?.twoFactorRedirect) {
    await request('TOTP', '/two-factor/verify-totp', cookies, {
      code: createTotpCode(totpSecret),
    })
  }

  const session = await request('Session', '/get-session', cookies)

  if (session?.user?.email?.toLowerCase() !== email.toLowerCase()) {
    throw new Error('The preview returned no session of the test account')
  }

  return {
    expiresAt: session.session.expiresAt,
    cookies: [...cookies]
      .filter(([name]) => SESSION_COOKIES.test(name))
      .map(([name, value]) => ({ name, value })),
  }
}

async function main() {
  const {
    PREVIEW_TEST_EMAIL: email,
    PREVIEW_TEST_PASSWORD: password,
    PREVIEW_TEST_TOTP_SECRET: totpSecret,
    SESSION_PUBLIC_KEY: recipientKey,
  } = process.env

  if (!email || !password || !totpSecret) {
    throw new Error(
      'The preview-sign-in environment needs PREVIEW_TEST_EMAIL, '
      + 'PREVIEW_TEST_PASSWORD and PREVIEW_TEST_TOTP_SECRET',
    )
  }

  readPublicKey(recipientKey)

  const session = await signIn({
    email: email.trim(),
    password: password.replace(/\r?\n$/, ''),
    totpSecret: totpSecret.trim(),
  })

  console.log(
    `::notice title=${ANNOTATION_TITLE}::${sealSession(session, recipientKey)}`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main()
  } catch (exception) {
    console.log(`::error title=${ANNOTATION_TITLE}::${exception.message}`)
    process.exitCode = 1
  }
}
