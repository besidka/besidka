import type { KVNamespace } from '@cloudflare/workers-types'
import { CONNECTOR_CATEGORIES } from '~~/config/connectors-directory'
import type { ConnectorCategoryId } from '~~/config/connectors-directory'
import { REGISTRY_SEARCH_PAGE_SIZE } from '#shared/utils/connectors-policy'
import {
  countDirectoryCategories,
  directoryUrlKey,
  listCategoryDirectoryEntries,
  listNewDirectoryEntries,
  listTopDirectoryEntries,
  searchDirectoryIndex,
} from '#shared/utils/connectors-directory'
import type {
  DirectoryEntry,
  DirectoryIndex,
} from '#shared/utils/connectors-directory'
import type {
  ConnectorDirectoryCategorySection,
  ConnectorDirectoryHome,
  ConnectorDirectoryItem,
} from '#shared/types/connectors.d'
import type { DirectoryStateReader } from '~~/server/utils/organizations/requested-connectors'
import { listConnectorUrls } from '~~/server/utils/connectors/store'
import { loadDirectoryIndex } from '~~/server/utils/connectors/directory-index'
import {
  createDirectoryStateReader,
} from '~~/server/utils/organizations/requested-connectors'

export const DIRECTORY_HOME_SECTION_SIZE = 6
export const DIRECTORY_VIEWS = ['all', 'top', 'new'] as const

export type DirectoryView = typeof DIRECTORY_VIEWS[number]

export interface RegistrySearchResult {
  items: ConnectorDirectoryItem[]
  nextCursor: number | null
  total: number | null
  syncing?: true
}

export interface RegistrySearchInput {
  query: string
  cursor: number
  userId: number
  /** The organization of the open space, or null. */
  organizationId: number | null
  category?: ConnectorCategoryId | null
  view?: DirectoryView
}

type RegistryDatabase = ReturnType<typeof useDb>

/**
 * The user's own connectors by remote address (decrypted in memory; a user
 * has at most 20), so a directory card can say "Added" and open the
 * connector. A row that was never connected still matches (so Connect
 * finishes that row instead of adding a second one) but is not "added".
 * Only the id and the connected flag of a match ever leave this function.
 */
export async function loadAddedConnectorIds(
  db: RegistryDatabase,
  userId: number,
): Promise<Map<string, AddedConnectorMatch>> {
  const added = new Map<string, AddedConnectorMatch>()

  for (const connector of await listConnectorUrls(db, userId, null)) {
    added.set(directoryUrlKey(connector.url), {
      id: connector.id,
      isConnected: connector.isConnected,
    })
  }

  return added
}

export interface AddedConnectorMatch {
  id: string
  isConnected: boolean
}

/** What a page of directory cards says about this person. */
export interface DirectoryReader {
  added: ReadonlyMap<string, AddedConnectorMatch>
  readOrganizationState: DirectoryStateReader | null
}

export async function createDirectoryReader(
  db: RegistryDatabase,
  person: { userId: number, organizationId: number | null },
): Promise<DirectoryReader> {
  const { userId, organizationId } = person
  const [added, readOrganizationState] = await Promise.all([
    loadAddedConnectorIds(db, userId),
    organizationId === null
      ? null
      : createDirectoryStateReader(db, { userId, organizationId }),
  ])

  return { added, readOrganizationState }
}

export async function toDirectoryItem(
  entry: DirectoryEntry,
  { added, readOrganizationState }: DirectoryReader,
): Promise<ConnectorDirectoryItem> {
  const match = added.get(directoryUrlKey(entry.remoteUrl)) ?? null

  return {
    id: entry.id,
    name: entry.name,
    title: entry.title,
    description: entry.description,
    remoteUrl: entry.remoteUrl,
    host: entry.host,
    authHint: entry.headerNames.length > 0 ? 'header' : 'unknown',
    presetId: entry.presetId,
    publisher: entry.publisher,
    isOfficial: entry.isOfficial,
    isCurated: entry.curatedRank !== null,
    category: entry.category,
    isAdded: match?.isConnected ?? false,
    addedConnectorId: match?.id ?? null,
    organization: await readOrganizationState?.(entry.remoteUrl) ?? null,
  }
}

function selectEntries(
  index: DirectoryIndex,
  input: RegistrySearchInput,
): DirectoryEntry[] {
  const category = input.category ?? null

  if (input.query) {
    return searchDirectoryIndex(index, input.query, (entry) => {
      return category === null || entry.category === category
    })
  }

  if (input.view === 'top') {
    return listTopDirectoryEntries(index)
  }

  if (input.view === 'new') {
    return listNewDirectoryEntries(index)
  }

  return listCategoryDirectoryEntries(index, category)
}

/**
 * One page of the directory (docs/connectors.md section 10.3): a ranked
 * search when there is a query (optionally inside one category), else the
 * Top or New list, one category, or every entry in the browse order. It
 * reads only the cached directory index, never the registry. An empty
 * mirror answers `syncing: true`. Each item carries the id of the user's
 * own connector for the same address, if any, and in the space of an
 * organization what its rules say about the address.
 */
export async function searchMcpRegistry(
  db: RegistryDatabase,
  kv: KVNamespace,
  input: RegistrySearchInput,
): Promise<RegistrySearchResult> {
  const index = await loadDirectoryIndex(db, kv)

  if (index.sourceRows === 0 && input.cursor === 0) {
    return { items: [], nextCursor: null, total: 0, syncing: true }
  }

  const entries = selectEntries(index, input)
  const page = entries.slice(
    input.cursor,
    input.cursor + REGISTRY_SEARCH_PAGE_SIZE,
  )
  const nextCursor = input.cursor + REGISTRY_SEARCH_PAGE_SIZE
  const items: ConnectorDirectoryItem[] = []

  if (page.length > 0) {
    const reader = await createDirectoryReader(db, input)

    for (const entry of page) {
      items.push(await toDirectoryItem(entry, reader))
    }
  }

  return {
    items,
    nextCursor: nextCursor < entries.length ? nextCursor : null,
    total: input.cursor === 0 ? entries.length : null,
  }
}

/**
 * The Discover home: six Top and six New cards, then every category that
 * has entries, in the taxonomy order, with its count and first six cards.
 */
export async function loadMcpRegistryHome(
  db: RegistryDatabase,
  kv: KVNamespace,
  person: { userId: number, organizationId: number | null },
): Promise<ConnectorDirectoryHome> {
  const index = await loadDirectoryIndex(db, kv)
  const reader = await createDirectoryReader(db, person)
  const top = listTopDirectoryEntries(index)
  const newest = listNewDirectoryEntries(index)
  const counts = countDirectoryCategories(index)

  const categories: ConnectorDirectoryCategorySection[] = []

  async function firstItems(
    entries: DirectoryEntry[],
  ): Promise<ConnectorDirectoryItem[]> {
    return await Promise.all(entries
      .slice(0, DIRECTORY_HOME_SECTION_SIZE)
      .map(entry => toDirectoryItem(entry, reader)))
  }

  for (const { id, label } of CONNECTOR_CATEGORIES) {
    const total = counts.get(id) ?? 0

    if (total > 0) {
      categories.push({
        id,
        label,
        count: total,
        items: await firstItems(listCategoryDirectoryEntries(index, id)),
      })
    }
  }

  return {
    top: await firstItems(top),
    topCount: top.length,
    new: await firstItems(newest),
    newCount: newest.length,
    categories,
    total: index.entries.length,
    ...(index.sourceRows === 0 ? { syncing: true as const } : {}),
  }
}

/**
 * One directory entry by id for the detail view, or null when the id is not
 * in the directory (unknown, inactive, filtered out or a duplicate).
 */
export async function findMcpRegistryEntry(
  db: RegistryDatabase,
  kv: KVNamespace,
  id: string,
): Promise<DirectoryEntry | null> {
  const index = await loadDirectoryIndex(db, kv)

  return index.byId.get(id) ?? null
}
