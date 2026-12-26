interface KnownRevisions {
  existing: number[]
  deleted: number[]
}

/**
 * The version numbers seen on this page for each document, keyed by the page
 * path and the id of its first version. Every document card reports its own
 * version once its status loads, so an older card can say a newer version
 * exists without another request, also right after a new version is made. A
 * deleted version never counts as newer, but still counts as a version, so
 * the card left over keeps its number. The page path keeps a version made in
 * a branch out of the chat the branch came from, which does not show it.
 */
export function useDocumentVersions() {
  const route = useRoute()
  const knownRevisions = useState<Record<string, KnownRevisions>>(
    'documents:known-revisions',
    () => ({}),
  )

  function keyOf(rootDocumentId: string): string {
    return `${route.path}:${rootDocumentId}`
  }

  function getKnown(rootDocumentId: string): KnownRevisions {
    return knownRevisions.value[keyOf(rootDocumentId)]
      ?? { existing: [], deleted: [] }
  }

  function registerRevision(rootDocumentId: string, revision: number): void {
    const known = getKnown(rootDocumentId)

    if (
      known.existing.includes(revision)
      || known.deleted.includes(revision)
    ) {
      return
    }

    knownRevisions.value = {
      ...knownRevisions.value,
      [keyOf(rootDocumentId)]: {
        ...known,
        existing: [...known.existing, revision],
      },
    }
  }

  function markRevisionDeleted(
    rootDocumentId: string,
    revision: number,
  ): void {
    const known = getKnown(rootDocumentId)

    if (known.deleted.includes(revision)) {
      return
    }

    knownRevisions.value = {
      ...knownRevisions.value,
      [keyOf(rootDocumentId)]: {
        existing: known.existing.filter(entry => entry !== revision),
        deleted: [...known.deleted, revision],
      },
    }
  }

  function getLatestRevision(rootDocumentId: string): number {
    return Math.max(0, ...getKnown(rootDocumentId).existing)
  }

  function hasSeveralVersions(rootDocumentId: string): boolean {
    const known = getKnown(rootDocumentId)

    return Math.max(0, ...known.existing, ...known.deleted) > 1
  }

  return {
    registerRevision,
    markRevisionDeleted,
    getLatestRevision,
    hasSeveralVersions,
  }
}
