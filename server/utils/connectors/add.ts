import { CURATED_CONNECTORS } from '~~/config/connectors-directory'
import type { CuratedConnector } from '~~/config/connectors-directory'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  CONNECTOR_TITLE_MAX_LENGTH,
} from '#shared/utils/connectors-policy'
import type { ConnectorCreatedVia } from '#shared/utils/connectors-policy'
import { sanitizeConnectorText } from '#shared/utils/connectors-text'
import {
  allocateConnectorSlug,
  deriveConnectorSlugBase,
  deriveConnectorSlugBaseFromTitle,
} from '#shared/utils/connectors-slug'
import {
  CONNECTOR_PRESETS,
  findConnectorPreset,
  findConnectorPresetByHost,
  findConnectorPresetByUrl,
} from '~~/config/connectors-catalog'
import * as schema from '~~/server/db/schema'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { createConnector } from '~~/server/utils/connectors/store'
import type {
  ConnectorRecord,
  OrganizationConnectionOwner,
} from '~~/server/utils/connectors/store'
import { parseSafeOutboundUrl } from '~~/server/utils/net/safe-url'
import type { SafeUrlRejection } from '~~/server/utils/net/safe-url'

type DbClient = ReturnType<typeof useDb>

const CURATED_ENTRIES = CURATED_CONNECTORS as readonly CuratedConnector[]
const GENERIC_NAMESPACE_LABELS: ReadonlySet<string> = new Set(['mcp'])

const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  ...CONNECTOR_PRESETS.map(preset => preset.id),
  ...CURATED_ENTRIES.flatMap((curated) => {
    return [
      curated.id,
      curated.presetId,
      deriveConnectorSlugBaseFromTitle(curated.title),
    ].filter((slug): slug is string => !!slug)
  }),
])

function registryNamespaceDomain(registryName: string): string | null {
  const labels = registryName.split('/')[0]?.split('.').reverse() ?? []

  if (labels.length > 2 && GENERIC_NAMESPACE_LABELS.has(labels[0]!)) {
    labels.shift()
  }

  return labels.length >= 2 ? labels.join('.') : null
}

function isSlugOwnedByHost(slug: string, hostname: string): boolean {
  if (findConnectorPresetByHost(hostname)?.id === slug) {
    return true
  }

  return CURATED_ENTRIES.some((curated) => {
    const names = [
      curated.id,
      curated.presetId,
      deriveConnectorSlugBaseFromTitle(curated.title),
    ]

    if (!names.includes(slug) || !curated.registryName) {
      return false
    }

    const domain = registryNamespaceDomain(curated.registryName)

    return domain !== null
      && (hostname === domain || hostname.endsWith(`.${domain}`))
  })
}

function claimableSlugBase(
  candidate: string | null,
  hostname: string,
): string | null {
  if (candidate === null) {
    return null
  }

  const isClaimable = !RESERVED_SLUGS.has(candidate)
    || isSlugOwnedByHost(candidate, hostname)

  return isClaimable ? candidate : null
}

export interface ConnectorTargetInput {
  url?: string
  title?: string
  presetId?: string
  source:
    | { via: 'app' }
    | { via: 'mcp', clientId: string }
    | { via: 'registry', entry: RegistryEntryAddress }
}

export type AddConnectorInput = ConnectorTargetInput & { userId: number }

export interface ResolvedConnectorTarget {
  url: string
  host: string
  title: string
  presetId: string | null
  slugBase: string
  allowOAuth: boolean
  headerNames: string[]
  createdVia: ConnectorCreatedVia
  createdByClientId: string | null
  /** Set when the address comes from the list of an organization. */
  organization: OrganizationConnectionOwner | null
  /** Its members sign in through its own app, and never with a key. */
  usesOrganizationApp?: boolean
}

export interface RegistryEntryAddress {
  name?: string
  remoteUrl: string
  title: string | null
  headerNames?: string[]
}

export interface AddedConnector {
  connector: ConnectorRecord
  host: string
}

/** An address like these can work inside a network of a company. */
const NOT_PUBLIC_REASONS: ReadonlySet<SafeUrlRejection> = new Set([
  'scheme',
  'ip-literal',
  'special-name',
  'port',
])

function invalidAddress() {
  return createError({
    message: 'This address is not allowed',
    status: 400,
    why: 'The connector address is not a public https URL with a host name',
    fix: 'Use the https address of the MCP server',
  })
}

const OWN_MCP_PATH = '/mcp'

function isOwnMcpPath(rawUrl: string): boolean {
  try {
    const pathname = new URL(rawUrl).pathname.replace(/\/+$/, '')

    return pathname.toLowerCase() === OWN_MCP_PATH
  } catch {
    return false
  }
}

function resolveCreatedVia(
  input: ConnectorTargetInput,
  isPreset: boolean,
): ConnectorCreatedVia {
  if (input.source.via === 'mcp') {
    return 'mcp'
  }

  if (input.source.via === 'registry' && !isPreset) {
    return 'registry'
  }

  return isPreset ? 'preset' : 'app'
}

/**
 * The address and title of an active entry of the local MCP Registry copy
 * (a curated title wins, so `com.notion/mcp` becomes "Notion"), or null for
 * an unknown or inactive id.
 */
export async function findActiveRegistryEntry(
  db: DbClient,
  registryId: string,
): Promise<RegistryEntryAddress | null> {
  const [entry] = await db.select({
    name: schema.mcpRegistryServers.name,
    remoteUrl: schema.mcpRegistryServers.remoteUrl,
    title: schema.mcpRegistryServers.title,
    status: schema.mcpRegistryServers.status,
    headerNames: schema.mcpRegistryServers.headerNames,
  })
    .from(schema.mcpRegistryServers)
    .where(eq(schema.mcpRegistryServers.id, registryId))
    .limit(1)

  if (entry?.status !== 'active') {
    return null
  }

  const curated = (CURATED_CONNECTORS as readonly CuratedConnector[])
    .find(item => item.registryName === entry.name)

  return {
    name: entry.name,
    remoteUrl: entry.remoteUrl,
    title: curated?.title ?? entry.title,
    headerNames: Array.isArray(entry.headerNames) ? entry.headerNames : [],
  }
}

export interface DirectoryAddress {
  url: string
  title: string
  presetId: string | null
}

/**
 * The entry of the directory with this address, or null when nobody but the
 * user vouches for it. A preset comes first, then a curated entry, because
 * anybody can publish an entry with an address that is not theirs. The
 * comparison ignores a trailing slash, like the list of an organization.
 */
export async function findDirectoryAddress(
  db: DbClient,
  url: string,
): Promise<DirectoryAddress | null> {
  const preset = findConnectorPresetByUrl(url)

  if (preset) {
    return { url: preset.url, title: preset.title, presetId: preset.id }
  }

  const { origin, pathname, search } = new URL(url)
  const path = pathname.replace(/\/+$/, '')
  const entries = await db.select({
    id: schema.mcpRegistryServers.id,
    name: schema.mcpRegistryServers.name,
  })
    .from(schema.mcpRegistryServers)
    .where(and(
      inArray(schema.mcpRegistryServers.remoteUrl, [
        `${origin}${path}${search}`,
        `${origin}${path}/${search}`,
      ]),
      eq(schema.mcpRegistryServers.status, 'active'),
    ))
    .orderBy(asc(schema.mcpRegistryServers.id))
  const known = entries.find(({ name }) => {
    return CURATED_ENTRIES.some(({ registryName }) => registryName === name)
  }) ?? entries[0]
  const entry = known ? await findActiveRegistryEntry(db, known.id) : null

  if (!entry) {
    return null
  }

  const target = resolveConnectorTarget({ source: { via: 'registry', entry } })

  return { url: target.url, title: target.title, presetId: null }
}

/**
 * Turns what the user picked (a preset, a directory entry or an address)
 * into the connector to create: the URL is checked syntactically, a preset's
 * own URL (or a directory entry's, from the local MCP Registry copy)
 * replaces the input, and the title, slug base and `createdVia` follow.
 * Pure: no request is made and nothing is stored. Anything added over MCP is
 * recorded as `mcp` with the OAuth client that added it, even from a preset;
 * a directory entry as `registry`.
 */
export function resolveConnectorTarget(
  input: ConnectorTargetInput,
): ResolvedConnectorTarget {
  const preset = input.presetId ? findConnectorPreset(input.presetId) : null

  if (input.presetId && !preset) {
    throw createError({
      message: 'Unknown preset',
      status: 400,
      why: 'No catalog entry has this id',
      fix: 'Pick a preset from the list',
    })
  }

  const registryEntry = input.source.via === 'registry'
    ? input.source.entry
    : null
  const rawUrl = preset?.url ?? registryEntry?.remoteUrl ?? input.url

  if (!rawUrl) {
    throw invalidAddress()
  }

  const parsed = parseSafeOutboundUrl(rawUrl)

  if (!parsed.ok) {
    if (parsed.reason === 'own-host' && isOwnMcpPath(rawUrl)) {
      throw createConnectorError('CONNECTOR_OWN_SERVER')
    }

    throw NOT_PUBLIC_REASONS.has(parsed.reason)
      ? createConnectorError('CONNECTOR_NOT_PUBLIC')
      : invalidAddress()
  }

  const typedTitle = sanitizeConnectorText(
    input.title ?? '',
    CONNECTOR_TITLE_MAX_LENGTH,
  )
  const registryTitle = sanitizeConnectorText(
    registryEntry?.title ?? '',
    CONNECTOR_TITLE_MAX_LENGTH,
  )
  const title = typedTitle || preset?.title || registryTitle
    || parsed.url.hostname
  const domainSlugBase = deriveConnectorSlugBase(parsed.url.hostname)
  const ownCurated = registryEntry?.name
    ? CURATED_CONNECTORS.find((curated) => {
      return 'registryName' in curated
        && curated.registryName === registryEntry.name
    })
    : undefined
  const slugBase = preset?.id
    ?? ownCurated?.id
    ?? claimableSlugBase(
      deriveConnectorSlugBaseFromTitle(registryTitle),
      parsed.url.hostname,
    )
    ?? claimableSlugBase(
      deriveConnectorSlugBaseFromTitle(typedTitle),
      parsed.url.hostname,
    )
    ?? claimableSlugBase(
      domainSlugBase,
      parsed.url.hostname,
    )
    ?? allocateConnectorSlug(domainSlugBase, RESERVED_SLUGS)

  return {
    url: parsed.url.toString(),
    host: parsed.url.host,
    title,
    presetId: preset?.id ?? null,
    slugBase,
    allowOAuth: !preset || preset.auth.includes('oauth'),
    headerNames: preset?.headerName
      ? [preset.headerName]
      : registryEntry?.headerNames ?? [],
    createdVia: resolveCreatedVia(input, preset !== null),
    createdByClientId: input.source.via === 'mcp'
      ? input.source.clientId
      : null,
    organization: null,
  }
}

/**
 * Adds a connector over MCP (docs/connectors.md section 5.1): no request is
 * made to the address, and the row starts disabled in `needs-auth`. The app
 * never uses this: it creates a connector only after a connect succeeded
 * (`POST /api/v1/connectors`, the OAuth callback).
 */
export async function addConnector(
  db: DbClient,
  input: AddConnectorInput,
): Promise<AddedConnector> {
  const target = resolveConnectorTarget(input)
  const connector = await createConnector(db, {
    userId: input.userId,
    title: target.title,
    url: target.url,
    slugBase: target.slugBase,
    createdVia: target.createdVia,
    presetId: target.presetId,
    createdByClientId: target.createdByClientId,
  })

  return { connector, host: target.host }
}
