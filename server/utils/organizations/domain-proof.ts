import { z } from 'zod'
import {
  buildDomainRecordName,
  buildDomainRecordValue,
} from '#shared/utils/organization-domains'

const DNS_ENDPOINT = 'https://cloudflare-dns.com/dns-query'
const DNS_TIMEOUT_MS = 5000
const DNS_TYPE_TXT = 16
const DNS_STATUS_NO_ERROR = 0
const DNS_STATUS_NO_SUCH_NAME = 3

const dnsAnswerSchema = z.object({
  Status: z.number(),
  Answer: z.array(z.object({
    name: z.string(),
    type: z.number(),
    data: z.string(),
  })).optional(),
})

/**
 * - `proven`: the record is there.
 * - `missing`: DNS answered, and the record is not there.
 * - `unknown`: DNS did not answer, which proves nothing either way.
 */
export type DomainProof = 'proven' | 'missing' | 'unknown'

/** A long value comes in several quoted parts: `"abc" "def"`. */
function readTxtValue(data: string): string {
  return data.trim().replace(/"\s+"/g, '').replace(/^"|"$/g, '').trim()
}

function normalizeRecordName(name: string): string {
  return name.toLowerCase().replace(/\.$/, '')
}

/**
 * Looks for the record that proves a domain (BES-766), over HTTPS because a
 * Worker has no DNS client. The record must be on the asked name itself: with
 * a wildcard CNAME, DNS would answer with a record of another domain, and
 * whoever controls that one could prove this one.
 */
export async function readDomainProof(
  domain: string,
  token: string,
): Promise<DomainProof> {
  const recordName = buildDomainRecordName(domain)
  const recordValue = buildDomainRecordValue(token)
  const query = new URLSearchParams({ name: recordName, type: 'TXT' })

  try {
    const response = await fetch(`${DNS_ENDPOINT}?${query}`, {
      headers: { Accept: 'application/dns-json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(DNS_TIMEOUT_MS),
    })

    if (!response.ok) {
      return 'unknown'
    }

    const answer = dnsAnswerSchema.parse(await response.json())

    if (
      answer.Status !== DNS_STATUS_NO_ERROR
      && answer.Status !== DNS_STATUS_NO_SUCH_NAME
    ) {
      return 'unknown'
    }

    const isProven = answer.Answer?.some((record) => {
      return record.type === DNS_TYPE_TXT
        && normalizeRecordName(record.name) === recordName
        && readTxtValue(record.data) === recordValue
    })

    return isProven ? 'proven' : 'missing'
  } catch {
    return 'unknown'
  }
}
