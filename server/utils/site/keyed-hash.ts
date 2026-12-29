import { createError } from 'evlog'
import { bytesToHex, deriveHkdfBytes } from '~~/server/utils/hkdf'

export type KeyedHash = (...parts: readonly unknown[]) => Promise<string>

/**
 * HMAC-SHA-256 as hex for one purpose of free access, named by `info`
 * (BES-803). It needs the encryption key of the site, so nobody can find an
 * address or an account by trying all of them.
 */
export async function createKeyedHash(info: string): Promise<KeyedHash> {
  const encryptionKey = String(useRuntimeConfig().encryptionKey ?? '')

  if (!encryptionKey) {
    throw createError({
      message: 'Free access is not available',
      status: 503,
      why: 'The encryption key of this site is not set.',
    })
  }

  const key = await crypto.subtle.importKey(
    'raw',
    await deriveHkdfBytes(encryptionKey, info),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )

  return async (...parts) => {
    const signature = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(JSON.stringify(parts)),
    )

    return bytesToHex(new Uint8Array(signature))
  }
}
