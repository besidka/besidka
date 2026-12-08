import { reactive } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { useDocumentVersions } from '../../../app/composables/document-versions'

const mockRoute = reactive<{ path: string }>({ path: '/chats/chat-a' })

mockNuxtImport('useRoute', () => {
  return () => mockRoute
})

describe('useDocumentVersions', () => {
  beforeEach(() => {
    mockRoute.path = '/chats/chat-a'
    useState<Record<string, number>>('documents:latest-revisions').value = {}
  })

  it('keeps the highest version reported for a document', () => {
    const versions = useDocumentVersions()

    versions.registerRevision('doc_root', 2)
    versions.registerRevision('doc_root', 1)

    expect(versions.getLatestRevision('doc_root')).toBe(2)
    expect(versions.getLatestRevision('doc_other')).toBe(0)
  })

  it('keeps a version seen in a branch out of the chat it came from', () => {
    useDocumentVersions().registerRevision('doc_root', 1)

    mockRoute.path = '/chats/chat-b'
    useDocumentVersions().registerRevision('doc_root', 2)

    expect(useDocumentVersions().getLatestRevision('doc_root')).toBe(2)

    mockRoute.path = '/chats/chat-a'

    expect(useDocumentVersions().getLatestRevision('doc_root')).toBe(1)
  })
})
