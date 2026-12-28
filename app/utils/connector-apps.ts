import type { OrganizationConnectorItem } from '#shared/types/organization-connectors.d'
import type { ConnectorAppService } from '~~/config/connector-apps'
import {
  buildSlackAppUrl,
  findConnectorAppService,
} from '~~/config/connector-apps'

export interface ConnectorAppStep {
  text: string
  link?: { id: string, text: string, url: string }
}

/** Nobody can sign in to this connector until the organization adds an app. */
export function isConnectorAppMissing(
  connector: Pick<OrganizationConnectorItem, 'app' | 'account' | 'host'>,
): boolean {
  return !connector.app
    && !connector.account
    && findConnectorAppService(connector.host)?.isAppRequired === true
}

const GITHUB_APP_GUIDE_URL
  = 'https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app'

/** How to register the app, for the owner or admin who fills in the form. */
export function getConnectorAppSteps(
  serviceId: ConnectorAppService['id'] | null,
  { redirectUrl, scopes }: { redirectUrl: string, scopes: readonly string[] },
): ConnectorAppStep[] {
  if (serviceId === 'slack') {
    return [
      {
        text: 'Create the app in your workspace. The form there has the '
          + 'redirect address and the permissions below already.',
        link: {
          id: 'create',
          text: 'Create the app in Slack',
          url: buildSlackAppUrl(redirectUrl, scopes),
        },
      },
      {
        text: 'In Agents, check that "Slack Model Context Protocol (MCP) '
          + 'Server" is on. Leave PKCE off in OAuth & Permissions, and do not '
          + 'limit the app to IP addresses.',
      },
      {
        text: 'Copy the client ID and the client secret from Basic '
          + 'Information. Your workspace may ask an admin to approve the app.',
      },
    ]
  }

  if (serviceId === 'github') {
    return [
      {
        text: 'In the settings of your GitHub organization, open Developer '
          + 'settings, GitHub Apps, New GitHub App. Use the redirect address '
          + 'below as the callback URL, let user tokens expire, and turn the '
          + 'webhook off.',
        link: {
          id: 'guide',
          text: 'Guide from GitHub',
          url: GITHUB_APP_GUIDE_URL,
        },
      },
      {
        text: 'Give it read-only permissions, such as Contents, Issues, Pull '
          + 'requests and Metadata. People never get more than their own '
          + 'account can do.',
      },
      {
        text: 'Generate a client secret, then install the app in your '
          + 'organization and choose the repositories.',
      },
    ]
  }

  return [
    {
      text: 'Register Besidka as a web application with a client secret at '
        + 'the service, with the redirect address below.',
    },
    {
      text: 'Give it the permissions that your people need, first only those '
        + 'that read.',
    },
    { text: 'Copy its client ID and client secret.' },
  ]
}
