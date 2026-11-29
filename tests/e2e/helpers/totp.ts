import { createHmac } from 'node:crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TOTP_PERIOD_SECONDS = 30
const TOTP_DIGITS = 6
const MILLISECONDS_PER_SECOND = 1000
const BITS_PER_BYTE = 8
const BITS_PER_BASE32_CHARACTER = 5

export function decodeBase32(encoded: string): Buffer {
  const normalized = encoded
    .replace(/=+$/, '')
    .replace(/\s+/g, '')
    .toUpperCase()
  const bytes: number[] = []
  let buffer = 0
  let bufferedBits = 0

  for (const character of normalized) {
    const value = BASE32_ALPHABET.indexOf(character)

    if (value === -1) {
      throw new Error(`Invalid base32 character: ${character}`)
    }

    buffer = (buffer << BITS_PER_BASE32_CHARACTER) | value
    bufferedBits += BITS_PER_BASE32_CHARACTER

    if (bufferedBits >= BITS_PER_BYTE) {
      bufferedBits -= BITS_PER_BYTE
      bytes.push((buffer >> bufferedBits) & 0xff)
      buffer &= (1 << bufferedBits) - 1
    }
  }

  return Buffer.from(bytes)
}

export function readTotpSecret(totpURI: string): string {
  const secret = new URL(totpURI).searchParams.get('secret')

  if (!secret) {
    throw new Error('The TOTP URI carries no secret')
  }

  return secret
}

export function generateTotp(
  base32Secret: string,
  timestampMs: number = Date.now(),
): string {
  const counter = Math.floor(
    timestampMs / MILLISECONDS_PER_SECOND / TOTP_PERIOD_SECONDS,
  )
  const counterBuffer = Buffer.alloc(8)

  counterBuffer.writeBigUInt64BE(BigInt(counter))

  const digest = createHmac('sha1', decodeBase32(base32Secret))
    .update(counterBuffer)
    .digest()
  const offset = digest[digest.length - 1]! & 0x0f
  const binaryCode = ((digest[offset]! & 0x7f) << 24)
    | (digest[offset + 1]! << 16)
    | (digest[offset + 2]! << 8)
    | digest[offset + 3]!
  const code = binaryCode % 10 ** TOTP_DIGITS

  return String(code).padStart(TOTP_DIGITS, '0')
}
