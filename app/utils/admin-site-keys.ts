import type { SiteKeyChange } from '#shared/utils/site-keys'
import type { AdminChangeEntry, AdminChangeSummary } from '~/utils/admin-list'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import { isSiteKeyChange } from '#shared/utils/site-keys'
import { describeUnknownAdminChange, readAdminRecord } from '~/utils/admin-list'

export const ADMIN_SITE_KEYS_HISTORY_KEY = 'admin-site-keys-history'

const CHANGE_TEXTS: Record<SiteKeyChange, string> = {
  'created': 'Key added',
  'replaced': 'Key replaced',
  'deleted': 'Key deleted',
  'paid-tier-confirmed': 'Paid tier confirmed',
  'paid-tier-withdrawn': 'Paid tier confirmation removed',
}

export function describeSiteKeyChange(
  entry: AdminChangeEntry,
): AdminChangeSummary {
  const { change, provider } = readAdminRecord(entry.after) ?? {}

  if (!isSiteKeyChange(change) || typeof provider !== 'string') {
    return describeUnknownAdminChange(entry)
  }

  return {
    title: resolveProviderMetaByKeyProviderId(provider)?.label ?? provider,
    details: CHANGE_TEXTS[change],
  }
}
