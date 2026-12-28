import { sha256Hex } from '#shared/utils/knowledge-hash'

/**
 * The one spelling of an address that the rules of an organization compare.
 * Only the slash at the end is not part of it: the path and the query can
 * name another server, so they must be the same.
 */
export function normalizeConnectorAddress(url: string): string {
  const { origin, pathname, search } = new URL(url)

  return `${origin}${pathname.replace(/\/+$/, '')}${search}`
}

/** An address can hold a secret, so it is saved as a hash for each list. */
export async function hashConnectorAddress(
  organizationId: number,
  url: string,
): Promise<string> {
  return await sha256Hex(
    `${organizationId}\n${normalizeConnectorAddress(url)}`,
  )
}

/** Without the port, so another port of a blocked host is blocked too. */
export function readAddressHost(url: string): string {
  return new URL(url).hostname
}
