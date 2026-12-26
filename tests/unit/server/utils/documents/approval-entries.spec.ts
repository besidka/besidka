import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import { seedDocument } from '../../../../setup/helpers/documents-db'
import * as schema from '~~/server/db/schema'
import type { DocumentPermissions } from '#shared/utils/document-tool-permissions'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const { allowDocumentToolsInSend, buildDocumentApprovalEntries } = await import(
  '~~/server/utils/documents/approval-entries'
)
const { createDefaultDocumentPermissions } = await import(
  '~~/server/utils/documents/tool-permissions'
)

const ALL_TOOLS = [
  'create_artifact',
  'update_artifact',
  'create_document',
  'read_document',
  'view_images',
]

describe('buildDocumentApprovalEntries', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number
  let chatId: string

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db, null)
    chatId = (await seedChat(testDb.db, userId)).id
  })

  afterEach(() => {
    testDb.close()
  })

  function build(
    overrides: Partial<DocumentPermissions> = {},
    offeredToolNames: string[] = ALL_TOOLS,
  ) {
    return buildDocumentApprovalEntries({
      db: testDb.db,
      userId,
      chatId,
      permissions: { ...createDefaultDocumentPermissions(), ...overrides },
      offeredToolNames,
    })
  }

  it('gives each tool the mode of its own setting', () => {
    const entries = build({
      native__read_documents: { mode: 'ask', isDefault: false },
      native__write_artifacts: { mode: 'allow', isDefault: false },
    })

    expect([...entries].map(([toolName, entry]) => {
      return [toolName, entry.permissionMode, entry.isPermissionDefault]
    }).sort()).toEqual([
      ['create_artifact', 'allow', false],
      ['create_document', 'allow', true],
      ['read_document', 'ask', false],
      ['update_artifact', 'allow', false],
      ['view_images', 'ask', false],
    ])
  })

  it('has an entry for a Blocked tool, and none for a tool the send lacks '
    + 'for another reason', () => {
    const entries = build({
      native__write_documents: { mode: 'blocked', isDefault: false },
    }, ['read_document'])

    expect([...entries.keys()].sort())
      .toEqual(['create_document', 'read_document'])
    expect(entries.get('create_document')?.permissionMode).toBe('blocked')
  })

  it('names the document the model wants to write or read', async () => {
    const document = await seedDocument(testDb.db, {
      userId,
      originChatId: chatId,
      title: 'Trip plan',
    })
    const entries = build()

    expect(entries.get('create_document')?.summarize?.({ title: 'New CV' }))
      .toBe('Title: New CV')
    expect(await entries.get('read_document')?.describe?.({
      documentId: document.id,
    })).toBe('Title: Trip plan')
    expect(await entries.get('read_document')?.describe?.({
      documentId: 'missing',
    })).toBeNull()
  })

  it('never names an artifact of another user', async () => {
    const otherUserId = await seedUser(testDb.db, null)
    const [own] = await testDb.db.insert(schema.artifacts).values({
      userId,
      title: 'My quiz',
      kind: 'html',
      currentVersion: 1,
      totalBytes: 10,
      createdVia: 'chat',
    }).returning()
    const [other] = await testDb.db.insert(schema.artifacts).values({
      userId: otherUserId,
      title: 'Not yours',
      kind: 'html',
      currentVersion: 1,
      totalBytes: 10,
      createdVia: 'chat',
    }).returning()
    const describeArtifact = build().get('update_artifact')?.describe

    expect(await describeArtifact?.({ artifactId: `pub-${own!.id}` }))
      .toBe('Title: My quiz')
    expect(await describeArtifact?.({ artifactId: `pub-${other!.id}` })).toBeNull()
    expect(await describeArtifact?.({ artifactId: 'not-an-id' })).toBeNull()
  })

  it('applies Always allow from a card to the tools of that setting only',
    () => {
      const entries = build({
        native__write_artifacts: { mode: 'ask', isDefault: false },
        native__write_documents: { mode: 'ask', isDefault: false },
      })

      allowDocumentToolsInSend(entries, 'native__write_artifacts')

      expect(entries.get('create_artifact')?.permissionMode).toBe('allow')
      expect(entries.get('update_artifact')?.permissionMode).toBe('allow')
      expect(entries.get('create_document')?.permissionMode).toBe('ask')
    })
})
