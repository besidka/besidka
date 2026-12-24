import {
  GOOGLE_BYO_CAPABILITIES,
  getGoogleByoScopes,
} from '#shared/utils/google-byo'
import type { GoogleByoCapability } from '#shared/utils/google-byo'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import type { GoogleScope } from '#shared/utils/google-scopes'

export const GOOGLE_BYO_GUIDE_SUMMARY = 'How to set up your own Google client'

/** The public page with the same steps and the video (BES-477). */
export const GOOGLE_BYO_GUIDE_PAGE_PATH = '/guides/google-oauth-client'

const GOOGLE_CLOUD_CONSOLE_ORIGIN = 'https://console.cloud.google.com'

export interface GoogleByoGuideLink {
  label: string
  url: string
}

export const GOOGLE_PERSONAL_MODE_HELP_URL
  = 'https://support.google.com/cloud/answer/15544987'

export const GOOGLE_CLOUD_CONSOLE_LINKS = {
  personalMode: {
    label: 'Personal mode page',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/auth/overview/personal`,
  },
  createProject: {
    label: 'Create a project',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/projectcreate`,
  },
  branding: {
    label: 'Branding',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/auth/branding`,
  },
  audience: {
    label: 'Audience',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/auth/audience`,
  },
  dataAccess: {
    label: 'Data access',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/auth/scopes`,
  },
  clients: {
    label: 'Clients',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/auth/clients`,
  },
} as const satisfies Record<string, GoogleByoGuideLink>

export interface GoogleByoGuideApi extends GoogleByoGuideLink {
  capabilities: readonly GoogleByoCapability[]
}

export const GOOGLE_BYO_GUIDE_APIS: readonly GoogleByoGuideApi[] = [
  {
    label: 'Gmail API',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/apis/library/gmail.googleapis.com`,
    capabilities: ['gmail-read', 'gmail-compose'],
  },
  {
    label: 'Google Calendar API',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/apis/library/calendar-json.googleapis.com`,
    capabilities: ['calendar'],
  },
  {
    label: 'Google Drive API',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/apis/library/drive.googleapis.com`,
    capabilities: ['drive-read', 'drive-write'],
  },
  {
    label: 'Google Docs API',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/apis/library/docs.googleapis.com`,
    capabilities: ['drive-write'],
  },
  {
    label: 'Google Sheets API',
    url: `${GOOGLE_CLOUD_CONSOLE_ORIGIN}/apis/library/sheets.googleapis.com`,
    capabilities: ['drive-write'],
  },
]

export const GOOGLE_BYO_GUIDE_SIGN_IN_SCOPES: readonly GoogleScope[] = [
  GOOGLE_SCOPES.openid,
  GOOGLE_SCOPES.email,
]

const GOOGLE_BYO_GUIDE_CAPABILITY_LABELS: Readonly<
  Record<GoogleByoCapability, string>
> = {
  'drive-read': 'Google Drive, read only',
  'drive-write': 'Google Drive, change files',
  'gmail-read': 'Gmail, read only',
  'gmail-compose': 'Gmail drafts',
  'calendar': 'Google Calendar (both scopes)',
}

export const GOOGLE_BYO_GUIDE_DEFAULT_ORIGIN = 'https://besidka.com'

const PREVIEW_HOST_SUFFIX = '.workers.dev'

export interface GoogleByoGuideSite {
  origin: string
  authorizedDomain: string | null
}

function isIpAddress(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')
}

/**
 * The host the guide shows for the home page, the policy links and the
 * authorized domain, taken from a validated origin (the server-resolved
 * redirect URI of the card). A bad or missing value falls back to the
 * production host, so the guide never throws. The authorized domain is the
 * registrable domain (the last two labels, which is right for `besidka.com`
 * and every host of it); `null` on a `workers.dev` preview, whose suffix is
 * a public suffix that Google does not accept as an authorized domain, and
 * for an IP address.
 */
export function getGoogleByoGuideSite(
  origin: string | null | undefined,
): GoogleByoGuideSite {
  let host = ''
  let resolvedOrigin = GOOGLE_BYO_GUIDE_DEFAULT_ORIGIN

  try {
    const url = new URL(origin ?? '')

    if (url.protocol === 'https:' || url.protocol === 'http:') {
      host = url.hostname.toLowerCase()
      resolvedOrigin = url.origin
    }
  } catch {
    host = ''
  }

  if (!host) {
    return {
      origin: GOOGLE_BYO_GUIDE_DEFAULT_ORIGIN,
      authorizedDomain: new URL(GOOGLE_BYO_GUIDE_DEFAULT_ORIGIN).hostname,
    }
  }

  if (host.endsWith(PREVIEW_HOST_SUFFIX) || isIpAddress(host)) {
    return { origin: resolvedOrigin, authorizedDomain: null }
  }

  const labels = host.split('.')

  return {
    origin: resolvedOrigin,
    authorizedDomain: labels.length > 2 ? labels.slice(-2).join('.') : host,
  }
}

export interface GoogleByoGuideScopeGroup {
  capability: GoogleByoCapability
  label: string
  scopes: GoogleScope[]
}

/**
 * The scopes the guide lists per capability, taken from the same map the
 * start route uses, so the guide cannot name a scope Besidka does not ask
 * for or leave one out.
 */
export function getGoogleByoGuideScopeGroups(): GoogleByoGuideScopeGroup[] {
  return GOOGLE_BYO_CAPABILITIES.map((capability) => {
    return {
      capability,
      label: GOOGLE_BYO_GUIDE_CAPABILITY_LABELS[capability],
      scopes: getGoogleByoScopes([capability]),
    }
  })
}
