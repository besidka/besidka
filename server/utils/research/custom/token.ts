const TOKEN_BYTES = 32

export interface ResearchStepToken {
  token: string
  /** The only part of the token that the database keeps. */
  hash: string
}

function toHex(bytes: Uint8Array): string {
  return [...bytes]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  )

  return toHex(new Uint8Array(digest))
}

export async function createResearchStepToken(): Promise<ResearchStepToken> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)))

  return { token, hash: await hashToken(token) }
}

/**
 * Compares hashes, so the time that it takes says nothing about the token.
 */
export async function isResearchStepTokenValid(
  token: string,
  hash: string | null,
): Promise<boolean> {
  return hash !== null && await hashToken(token) === hash
}
