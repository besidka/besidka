import type { ConnectorAuthType } from '#shared/utils/connectors-policy'

export interface ConnectorPreset {
  id: string
  title: string
  url: string
  auth: readonly Exclude<ConnectorAuthType, 'none' | 'shared'>[]
  headerName: string | null
  notice: string | null
}

export const CONNECTOR_CATALOG_FOOTER
  = 'Names belong to their owners. Besidka is not affiliated with them.'

export const CONNECTOR_SIGN_IN_UNAVAILABLE_LABEL
  = 'Sign-in not available for Besidka yet'

/**
 * Servers whose only way in is OAuth and whose authorization server refuses
 * Besidka's client registration (probed 2026-11-16, docs/connectors.md
 * section 10.3). They stay in the directory without an Add button until the
 * server accepts Besidka.
 */
export const CONNECTOR_SIGN_IN_UNAVAILABLE_HOSTS: readonly string[] = [
  'mcp.vercel.com',
  'mcp.squareup.com',
  'mcp.circleci.com',
  'mcp.figma.com',
]

export const CONNECTOR_PRESETS = [
  {
    id: 'github',
    title: 'GitHub',
    url: 'https://api.githubcopilot.com/mcp/',
    auth: ['header'],
    headerName: 'Authorization',
    notice: 'Use a fine-grained personal access token with the fewest '
      + 'permissions you need.',
  },
  {
    id: 'notion',
    title: 'Notion',
    url: 'https://mcp.notion.com/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: 'If your workspace limits MCP clients, ask the admin to approve '
      + 'Besidka.',
  },
  {
    id: 'linear',
    title: 'Linear',
    url: 'https://mcp.linear.app/mcp',
    auth: ['oauth', 'header'],
    headerName: 'Authorization',
    notice: null,
  },
  {
    id: 'atlassian',
    title: 'Atlassian',
    url: 'https://mcp.atlassian.com/v2/mcp',
    auth: ['oauth', 'header'],
    headerName: 'Authorization',
    notice: 'Your Atlassian admin must allow besidka.com (or enable API '
      + 'tokens). Some tools use Rovo credits from your organization.',
  },
  {
    id: 'stripe',
    title: 'Stripe',
    url: 'https://mcp.stripe.com/',
    auth: ['oauth', 'header'],
    headerName: 'Authorization',
    notice: 'For a key, use an agent API key: Stripe stops accepting other '
      + 'secret keys on its MCP server from November 30, 2026.',
  },
  {
    id: 'vercel',
    title: 'Vercel',
    url: 'https://mcp.vercel.com/',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'supabase',
    title: 'Supabase',
    url: 'https://mcp.supabase.com/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'sentry',
    title: 'Sentry',
    url: 'https://mcp.sentry.dev/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'square',
    title: 'Square',
    url: 'https://mcp.squareup.com/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'intercom',
    title: 'Intercom',
    url: 'https://mcp.intercom.com/mcp',
    auth: ['header'],
    headerName: 'Authorization',
    notice: 'Intercom does not accept Besidka\'s sign-in yet, so use an API '
      + 'token. This is the US server; an EU workspace uses '
      + 'https://mcp.eu.intercom.com/mcp: add it by URL.',
  },
  {
    id: 'clickup',
    title: 'ClickUp',
    url: 'https://mcp.clickup.com/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'miro',
    title: 'Miro',
    url: 'https://mcp.miro.com/',
    auth: ['oauth'],
    headerName: null,
    notice: 'On an Enterprise plan an admin must turn on MCP first.',
  },
  {
    id: 'todoist',
    title: 'Todoist',
    url: 'https://ai.todoist.net/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'webflow',
    title: 'Webflow',
    url: 'https://mcp.webflow.com/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'wix',
    title: 'Wix',
    url: 'https://mcp.wix.com/mcp',
    auth: ['oauth'],
    headerName: null,
    notice: null,
  },
  {
    id: 'cloudflare',
    title: 'Cloudflare',
    url: 'https://mcp.cloudflare.com/mcp',
    auth: ['oauth', 'header'],
    headerName: 'Authorization',
    notice: 'Sign-in asks you to pick the permissions to grant. For a token, '
      + 'use a Cloudflare API token with the fewest permissions you need.',
  },
] as const satisfies readonly ConnectorPreset[]

export type ConnectorPresetId = typeof CONNECTOR_PRESETS[number]['id']

export function findConnectorPreset(
  presetId: string,
): ConnectorPreset | undefined {
  return CONNECTOR_PRESETS.find((preset) => {
    return preset.id === presetId
  })
}

function presetUrlKey(url: string): string {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname.replace(/\/+$/, '')

    return `${parsed.protocol}//${parsed.host.toLowerCase()}${path}`
      + parsed.search
  } catch {
    return url
  }
}

/**
 * The preset whose address is `url`, compared the way the directory compares
 * addresses: host case and a trailing slash do not matter, so
 * `https://mcp.stripe.com` and `https://MCP.stripe.com/` both find Stripe.
 */
export function findConnectorPresetByUrl(
  url: string,
): ConnectorPreset | undefined {
  const key = presetUrlKey(url)

  return CONNECTOR_PRESETS.find((preset) => {
    return presetUrlKey(preset.url) === key
  })
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
}

export function isConnectorSignInUnavailable(host: string): boolean {
  return CONNECTOR_SIGN_IN_UNAVAILABLE_HOSTS.includes(normalizeHost(host))
}

function registrableDomainOf(host: string): string {
  return host.split('.').slice(-2).join('.')
}

function presetHost(preset: ConnectorPreset): string {
  try {
    return normalizeHost(new URL(preset.url).host)
  } catch {
    return ''
  }
}

/**
 * The preset a server host belongs to: the preset's exact host, or any
 * subdomain of its registrable domain (`mcp.cloudflare.com` and
 * `docs.mcp.cloudflare.com` both belong to the Cloudflare preset). The match
 * is on a dot boundary, so `cloudflare.com.evil.com` and `evilcloudflare.com`
 * match nothing. Used only to pick a bundled brand mark for a connector that
 * was added by URL; it never changes how the connector signs in.
 */
export function findConnectorPresetByHost(
  host: string,
): ConnectorPreset | undefined {
  const normalized = normalizeHost(host)

  if (!normalized.includes('.')) {
    return undefined
  }

  const exact = CONNECTOR_PRESETS.find((preset) => {
    return presetHost(preset) === normalized
  })

  if (exact) {
    return exact
  }

  return CONNECTOR_PRESETS.find((preset) => {
    const domain = registrableDomainOf(presetHost(preset))

    return !!domain
      && (normalized === domain || normalized.endsWith(`.${domain}`))
  })
}

export interface WorkConnectorStep {
  text: string
  link?: { text: string, url: string }
}

/** A service that companies use, for the owners and admins (BES-832). */
export interface WorkConnector {
  id: string
  title: string
  presetId: ConnectorPresetId | null
  /** The address without a preset. Null when each company has its own. */
  url: string | null
  /** What the address of a company looks like. Only without a `url`. */
  addressExample: string | null
  /** How each person signs in, after "Each person". */
  signIn: string
  /**
   * One account for everybody makes sense and works with an ordinary key.
   * False for GitLab: it takes only one kind of token, which was not checked.
   */
  canShareAccount: boolean
  /** What an owner or admin prepares. Empty when there is nothing to do. */
  steps: readonly WorkConnectorStep[]
  /**
   * The day of the live check: connect, list the tools, read, one change after
   * an approval, disconnect. Without it the product does not show the entry.
   * What was checked is in "Services for work" in `docs/organizations.md`.
   */
  checkedAt: `${number}-${number}-${number}` | null
}

export const WORK_CONNECTORS: readonly WorkConnector[] = [
  {
    id: 'slack',
    title: 'Slack',
    presetId: null,
    url: 'https://mcp.slack.com/mcp',
    addressExample: null,
    signIn: 'signs in with their own Slack account',
    canShareAccount: false,
    steps: [
      {
        text: 'Add the connector, open its Sign-in and press "Add your app". '
          + 'The form opens a new Slack app that is already filled in.',
      },
      {
        text: 'Create the app in your workspace and paste its client ID and '
          + 'secret. Slack may ask an admin of the workspace to approve it.',
      },
    ],
    checkedAt: null,
  },
  {
    id: 'github',
    title: 'GitHub',
    presetId: 'github',
    url: null,
    addressExample: null,
    signIn: 'signs in through your GitHub app, or pastes a personal access '
      + 'token when there is no app',
    canShareAccount: true,
    steps: [
      {
        text: 'Add the connector, open its Sign-in and press "Add your app". '
          + 'The form says how to register the app in your organization.',
      },
      {
        text: 'Install the app on the repositories that Besidka may use.',
      },
    ],
    checkedAt: null,
  },
  {
    id: 'atlassian',
    title: 'Jira and Confluence Cloud',
    presetId: 'atlassian',
    url: null,
    addressExample: null,
    signIn: 'signs in with their own Atlassian account',
    canShareAccount: true,
    steps: [
      {
        text: 'In Atlassian Administration open Connectors, Atlassian MCP '
          + 'server, press "Add domain" and enter https://besidka.com/**',
        link: {
          text: 'How to allow a domain',
          url: 'https://support.atlassian.com/security-and-access-policies/docs/control-atlassian-rovo-mcp-server-settings/',
        },
      },
      {
        text: 'Only for one shared account: turn on "API token" on the same '
          + 'page.',
      },
    ],
    checkedAt: null,
  },
  {
    id: 'gitlab',
    title: 'GitLab.com',
    presetId: null,
    url: 'https://gitlab.com/api/v4/mcp',
    addressExample: null,
    signIn: 'signs in with their own GitLab account',
    canShareAccount: false,
    steps: [
      {
        text: 'An owner of your top-level group checks that "MCP client '
          + 'access" is on in the settings of the group, under Permissions '
          + 'and group features.',
        link: {
          text: 'GitLab MCP server',
          url: 'https://docs.gitlab.com/user/model_context_protocol/mcp_server/',
        },
      },
    ],
    checkedAt: null,
  },
  {
    id: 'gitlab-self-managed',
    title: 'GitLab, self-managed',
    presetId: null,
    url: null,
    addressExample: 'https://gitlab.example.com/api/v4/mcp',
    signIn: 'signs in with their own account of your GitLab',
    canShareAccount: false,
    steps: [
      {
        text: 'Your GitLab needs a public https address and version 19.2, or '
          + '18.6 with Premium or Ultimate.',
        link: {
          text: 'Servers your company hosts',
          url: '/help#company-servers',
        },
      },
      {
        text: 'An administrator of GitLab checks that MCP client access and '
          + 'OAuth dynamic client registration are on.',
      },
    ],
    checkedAt: '2026-12-28',
  },
  {
    id: 'jira-data-center',
    title: 'Jira Data Center',
    presetId: null,
    url: null,
    addressExample: 'https://mcp.example.com/mcp',
    signIn: 'pastes a personal access token of your Jira',
    canShareAccount: true,
    steps: [
      {
        text: 'Run mcp-atlassian, a community server under the MIT license, '
          + 'next to your Jira, with the settings from the guide. Atlassian '
          + 'does not make or support it.',
        link: {
          text: 'Servers your company hosts',
          url: '/help#company-servers',
        },
      },
      {
        text: 'Give it a public https address. A gateway can protect it.',
      },
    ],
    checkedAt: '2026-12-28',
  },
  {
    id: 'notion',
    title: 'Notion',
    presetId: 'notion',
    url: null,
    addressExample: null,
    signIn: 'signs in with their own Notion account',
    canShareAccount: false,
    steps: [
      {
        text: 'Only when your workspace limits MCP clients: an owner of the '
          + 'workspace approves Besidka.',
      },
    ],
    checkedAt: null,
  },
  {
    id: 'linear',
    title: 'Linear',
    presetId: 'linear',
    url: null,
    addressExample: null,
    signIn: 'signs in with their own Linear account',
    canShareAccount: true,
    steps: [],
    checkedAt: null,
  },
]

/** Only what passed a live check. */
export const CHECKED_WORK_CONNECTORS = WORK_CONNECTORS.filter((entry) => {
  return entry.checkedAt !== null
})
