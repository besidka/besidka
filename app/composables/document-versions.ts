/**
 * The newest version number seen on this page for each document, keyed by
 * the page path and the id of its first version. Every document card reports
 * its own version once its status loads, so an older card can say a newer
 * version exists without another request, also right after a new version is
 * made. The page path keeps a version made in a branch out of the chat the
 * branch came from, which does not show it.
 */
export function useDocumentVersions() {
  const route = useRoute()
  const latestRevisions = useState<Record<string, number>>(
    'documents:latest-revisions',
    () => ({}),
  )

  function keyOf(rootDocumentId: string): string {
    return `${route.path}:${rootDocumentId}`
  }

  function registerRevision(rootDocumentId: string, revision: number): void {
    const key = keyOf(rootDocumentId)
    const current = latestRevisions.value[key] ?? 0

    if (revision <= current) {
      return
    }

    latestRevisions.value = {
      ...latestRevisions.value,
      [key]: revision,
    }
  }

  function getLatestRevision(rootDocumentId: string): number {
    return latestRevisions.value[keyOf(rootDocumentId)] ?? 0
  }

  return { registerRevision, getLatestRevision }
}
