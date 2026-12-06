/**
 * The newest version number seen on this page for each document, keyed by
 * the id of its first version. Every document card reports its own version
 * once its status loads, so an older card can say a newer version exists
 * without another request, also right after a new version is made.
 */
export function useDocumentVersions() {
  const latestRevisions = useState<Record<string, number>>(
    'documents:latest-revisions',
    () => ({}),
  )

  function registerRevision(rootDocumentId: string, revision: number): void {
    const current = latestRevisions.value[rootDocumentId] ?? 0

    if (revision <= current) {
      return
    }

    latestRevisions.value = {
      ...latestRevisions.value,
      [rootDocumentId]: revision,
    }
  }

  function getLatestRevision(rootDocumentId: string): number {
    return latestRevisions.value[rootDocumentId] ?? 0
  }

  return { registerRevision, getLatestRevision }
}
