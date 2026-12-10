import { describe, expect, it } from 'vitest'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import {
  collectChatFileStorageKeys,
  readRunCodeRequestFileIds,
  resolveChatInputFiles,
} from '~~/server/utils/code-execution/chat-input-files'

const USER_ID = 7

interface Row {
  id: string
  name: string
  storageKey: string
  type: string
  size: number
  source: 'upload' | 'assistant' | 'connector'
  expiresAt: Date | null
  originMessageId: number | null
  externalSource: string | null
  googleDerivedAt: Date | null
}

function createRow(index: number, overrides: Partial<Row> = {}): Row {
  return {
    id: encodePublicId(index),
    name: `photo-${index}.jpg`,
    storageKey: `key-${index}.jpg`,
    type: 'image/jpeg',
    size: 100,
    source: 'upload',
    expiresAt: null,
    originMessageId: null,
    externalSource: null,
    googleDerivedAt: null,
    ...overrides,
  }
}

function createDb(rows: Row[]) {
  return {
    select: () => ({
      from: () => ({
        where: async () => rows,
      }),
    }),
  } as unknown as Parameters<typeof resolveChatInputFiles>[0]['db']
}

function filePart(storageKey: string) {
  return { type: 'file', url: `/files/${storageKey}`, mediaType: 'image/jpeg' }
}

describe('readRunCodeRequestFileIds', () => {
  it('reads the file ids of calls that turned Run code on, once each', () => {
    const parts = [
      { type: 'text', text: 'Cropping the pictures' },
      {
        type: 'tool-request_run_code',
        state: 'output-available',
        input: { reason: 'Crop', fileIds: ['a', 'b', 'a', 7] },
        output: { status: 'on' },
      },
      {
        type: 'tool-request_run_code',
        state: 'output-available',
        input: { reason: 'Again', fileIds: ['b', 'c'] },
        output: { status: 'on' },
      },
    ]

    expect(readRunCodeRequestFileIds(parts)).toEqual(['a', 'b', 'c'])
  })

  it('ignores calls that did not turn Run code on', () => {
    const parts = [
      {
        type: 'tool-request_run_code',
        state: 'output-available',
        input: { reason: 'Crop', fileIds: ['a'] },
        output: { status: 'unavailable' },
      },
      {
        type: 'tool-request_run_code',
        state: 'approval-requested',
        input: { reason: 'Crop', fileIds: ['b'] },
      },
    ]

    expect(readRunCodeRequestFileIds(parts)).toEqual([])
  })

  it('keeps at most ten ids', () => {
    const fileIds = Array.from({ length: 14 }, (_, index) => `id-${index}`)

    expect(readRunCodeRequestFileIds([{
      type: 'tool-request_run_code',
      state: 'output-available',
      input: { reason: 'Crop', fileIds },
      output: { status: 'on' },
    }])).toHaveLength(10)
  })
})

describe('collectChatFileStorageKeys', () => {
  it('collects local file urls of every message and skips others', () => {
    const keys = collectChatFileStorageKeys([
      { id: 1, parts: [filePart('one.jpg'), { type: 'text', text: 'x' }] },
      {
        id: 2,
        parts: [
          filePart('two.pdf'),
          { type: 'file', url: 'https://example.com/x.png' },
        ],
      },
      { id: 3, parts: null },
    ])

    expect([...keys]).toEqual(['one.jpg', 'two.pdf'])
  })
})

describe('resolveChatInputFiles', () => {
  it('keeps files a part of the chat points at or a message of it made', async () => {
    const attached = createRow(1)
    const made = createRow(2, {
      source: 'assistant',
      storageKey: 'made-2.png',
      originMessageId: 40,
    })
    const result = await resolveChatInputFiles({
      db: createDb([attached, made]),
      userId: USER_ID,
      messages: [
        { id: 39, parts: [filePart(attached.storageKey)] },
        { id: encodePublicId(40), parts: [] },
      ],
      fileIds: [made.id, attached.id],
    })

    expect(result.files.map(file => file.id)).toEqual([made.id, attached.id])
    expect(result.files[0]).toEqual({
      id: made.id,
      name: made.name,
      storageKey: made.storageKey,
      mediaType: made.type,
      size: made.size,
    })
    expect(result.notFoundIds).toEqual([])
  })

  it('reports files of other chats, Google files, connector images and expired files as not found', async () => {
    const otherChat = createRow(1, { originMessageId: 99 })
    const google = createRow(2, { externalSource: 'google' })
    const derived = createRow(3, { googleDerivedAt: new Date() })
    const connector = createRow(4, { source: 'connector' })
    const expired = createRow(5, { expiresAt: new Date(1000) })
    const messages = [{
      id: 40,
      parts: [
        filePart(google.storageKey),
        filePart(derived.storageKey),
        filePart(connector.storageKey),
        filePart(expired.storageKey),
      ],
    }]
    const fileIds = [otherChat, google, derived, connector, expired]
      .map(row => row.id)
    const result = await resolveChatInputFiles({
      db: createDb([otherChat, google, derived, connector, expired]),
      userId: USER_ID,
      messages,
      fileIds,
      now: new Date(5000),
    })

    expect(result.files).toEqual([])
    expect(result.notFoundIds).toEqual(fileIds)
  })

  it('never queries ids that cannot be file ids', async () => {
    const result = await resolveChatInputFiles({
      db: createDb([]),
      userId: USER_ID,
      messages: [],
      fileIds: ['../etc/passwd', ''],
    })

    expect(result).toEqual({
      files: [],
      notFoundIds: ['../etc/passwd', ''],
    })
  })
})
