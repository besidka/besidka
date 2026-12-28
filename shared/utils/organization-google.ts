import type { GoogleByoCapability } from '#shared/utils/google-byo'
import type { GoogleClientMode, GoogleScope } from '#shared/utils/google-scopes'
import type {
  GoogleService,
  GoogleToolCatalogEntry,
} from '#shared/utils/google-tool-catalog'
import type { OrganizationToolRule } from '#shared/utils/organization-connectors'
import {
  GOOGLE_BYO_CAPABILITIES,
  getGoogleByoScopes,
  isGoogleByoCapability,
} from '#shared/utils/google-byo'
import {
  GOOGLE_SERVICES,
  GOOGLE_TOOL_CATALOG,
} from '#shared/utils/google-tool-catalog'
import { ORGANIZATION_TOOL_RULES } from '#shared/utils/organization-connectors'

/**
 * Google in an organization (BES-828): an owner or admin saves one Google
 * OAuth client, and each member connects their own Google account through it.
 * See "Google" in `docs/organizations.md`.
 */

export const GOOGLE_ORGANIZATION_CALLBACK_PATH
  = '/api/v1/google/organization/callback'

export const GOOGLE_ORGANIZATION_RESULT_QUERY_KEY = 'google-organization'

export const ORGANIZATION_GOOGLE_REFUSED_CODE = 'ORGANIZATION_GOOGLE_REFUSED'

const MODE_PREFIX = 'organization:'
const MODE_PATTERN = /^organization:([1-9]\d{0,15})$/

/**
 * The connection of a member in one organization. The number is in the mode,
 * so no code that asks for `besidka` or `byo` can ever get such a connection,
 * and the other way around.
 */
export type OrganizationGoogleMode = `organization:${number}`

export type GoogleConnectionMode = GoogleClientMode | OrganizationGoogleMode

/** The same, where the number of the organization does not matter. */
export type GoogleClientKind = GoogleClientMode | 'organization'

export function toOrganizationGoogleMode(
  organizationId: number,
): OrganizationGoogleMode {
  return `${MODE_PREFIX}${organizationId}` as OrganizationGoogleMode
}

export function readOrganizationIdOfGoogleMode(mode: unknown): number | null {
  const match = typeof mode === 'string' ? MODE_PATTERN.exec(mode) : null

  return match ? Number(match[1]) : null
}

export function isOrganizationGoogleMode(
  mode: unknown,
): mode is OrganizationGoogleMode {
  return readOrganizationIdOfGoogleMode(mode) !== null
}

export type OrganizationGoogleServices = Readonly<
  Record<GoogleService, boolean>
>

export const ORGANIZATION_GOOGLE_SERVICES_OFF: OrganizationGoogleServices = {
  drive: false,
  gmail: false,
  calendar: false,
}

/** How the history names the client. */
export const ORGANIZATION_GOOGLE_SUBJECT = 'Google'

export const ORGANIZATION_GOOGLE_SERVICE_TITLES: Readonly<
  Record<GoogleService, string>
> = {
  drive: 'Google Drive',
  gmail: 'Gmail',
  calendar: 'Google Calendar',
}

/** What the client of an organization cannot do. Shown on both sides. */
export const ORGANIZATION_GOOGLE_DRIVE_LIMIT = 'Picking files in Google '
  + 'Drive, changing a Google Doc or Sheet in place and saving a Besidka file '
  + 'to Google Drive work only in the personal space, because they run on '
  + 'Besidka\'s own Google app.'

/** Only the tools that an owner or admin changed. */
export type OrganizationGoogleToolRules = Readonly<
  Record<string, OrganizationToolRule>
>

export interface OrganizationGoogleSettings {
  services: OrganizationGoogleServices
  toolRules: OrganizationGoogleToolRules
}

/**
 * The tools that work in an organization. The tools for files picked with
 * Google's Picker need the Google Cloud project of Besidka, so they stay in
 * the personal space.
 */
export const ORGANIZATION_GOOGLE_TOOLS: readonly GoogleToolCatalogEntry[]
  = GOOGLE_TOOL_CATALOG.filter(tool => tool.client === 'byo')

function findTool(toolName: string): GoogleToolCatalogEntry | undefined {
  return ORGANIZATION_GOOGLE_TOOLS.find(({ name }) => name === toolName)
}

/** Drops what is not a rule of a known tool. */
export function readOrganizationGoogleToolRules(
  value: unknown,
): OrganizationGoogleToolRules {
  if (!value || typeof value !== 'object') {
    return {}
  }

  return Object.fromEntries(Object.entries(value).filter(([name, rule]) => {
    return !!findTool(name) && ORGANIZATION_TOOL_RULES.includes(rule)
  }))
}

/**
 * The rule of one tool. A tool nobody changed follows the normal rules, which
 * ask before it runs. A tool of a service that is off, or one that does not
 * work in an organization, is off.
 */
export function getOrganizationGoogleToolRule(
  { services, toolRules }: OrganizationGoogleSettings,
  toolName: string,
): OrganizationToolRule {
  const tool = findTool(toolName)

  if (!tool || !services[tool.service]) {
    return 'off'
  }

  return toolRules[toolName] ?? 'allow'
}

/**
 * What a member is asked for at Google: only what the tools that are on need.
 * Changing files comes with reading them, as in the own client.
 */
export function getOrganizationGoogleCapabilities(
  settings: OrganizationGoogleSettings,
): GoogleByoCapability[] {
  const needed = new Set<GoogleByoCapability>()

  for (const tool of ORGANIZATION_GOOGLE_TOOLS) {
    if (
      isGoogleByoCapability(tool.neededCapability)
      && getOrganizationGoogleToolRule(settings, tool.name) !== 'off'
    ) {
      needed.add(tool.neededCapability)
    }
  }

  if (needed.has('drive-write')) {
    needed.add('drive-read')
  }

  return GOOGLE_BYO_CAPABILITIES.filter(capability => needed.has(capability))
}

export function getOrganizationGoogleScopes(
  settings: OrganizationGoogleSettings,
): GoogleScope[] {
  return getGoogleByoScopes(getOrganizationGoogleCapabilities(settings))
}

/** The services that have a tool a member can use. */
export function getUsableOrganizationGoogleServices(
  settings: OrganizationGoogleSettings,
): GoogleService[] {
  return GOOGLE_SERVICES.filter((service) => {
    return ORGANIZATION_GOOGLE_TOOLS.some((tool) => {
      return tool.service === service
        && getOrganizationGoogleToolRule(settings, tool.name) !== 'off'
    })
  })
}
