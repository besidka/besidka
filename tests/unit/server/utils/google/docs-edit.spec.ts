import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  editGoogleDoc,
  replaceGoogleDocContent,
} from '~~/server/utils/google/docs-edit'

const mocks = vi.hoisted(() => ({
  token: { status: 'ok', accessToken: 'token-1' } as Record<string, unknown>,
}))

vi.mock('~~/server/utils/google/tokens', () => ({
  GOOGLE_DRIVE_PICKED_TOKEN: {
    clientMode: 'besidka',
    requiredScopes: ['https://www.googleapis.com/auth/drive.file'],
  },
  getGoogleAccessToken: vi.fn(async () => mocks.token),
}))

const FILE_ID = 'f_1'
const DRIVE_ID = '1DocDocDocDocDocDocDocDocDocDoc01'

vi.mock('~~/server/utils/google/drive-save', () => ({
  isDecodableBesidkaId: (value: string) => value === FILE_ID,
}))

interface Call {
  url: string
  method: string
  contentType: string | null
  body: string | null
}

function fakeDb(row: Record<string, unknown> | null) {
  const chain = {
    select: () => chain,
    from: () => chain,
    where: () => chain,
    limit: async () => (row ? [row] : []),
  }

  return chain as unknown as ReturnType<typeof useDb>
}

function documentWith(texts: string[], revisionId: string) {
  const content: unknown[] = [{ endIndex: 1, sectionBreak: {} }]
  let cursor = 1

  for (const text of texts) {
    const content_ = `${text}\n`
    const endIndex = cursor + content_.length

    content.push({
      startIndex: cursor,
      endIndex,
      paragraph: {
        elements: [{
          startIndex: cursor,
          endIndex,
          textRun: { content: content_ },
        }],
        paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
      },
    })
    cursor = endIndex
  }

  return {
    documentId: DRIVE_ID,
    revisionId,
    tabs: [{
      tabProperties: { tabId: 't.0' },
      documentTab: { body: { content } },
    }],
  }
}

const OWN_DOC = {
  id: DRIVE_ID,
  name: 'Plan',
  mimeType: 'application/vnd.google-apps.document',
  ownedByMe: true,
  shared: false,
  trashed: false,
  capabilities: { canEdit: true },
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const MISMATCH = {
  error: {
    code: 400,
    status: 'FAILED_PRECONDITION',
    message: 'The required revision ID \'x\' does not match the latest '
      + 'revision.',
  },
}

function createGoogle(options: {
  metadata?: Record<string, unknown>
  documents?: unknown[]
  batchAnswers?: Array<{ status: number, body: unknown }>
  uploadStatus?: number
}) {
  const calls: Call[] = []
  const documents = [...(options.documents ?? [])]
  const batchAnswers = [...(options.batchAnswers ?? [])]

  const fetchImpl = vi.fn(async (input: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    const body = init.body instanceof Uint8Array
      ? new TextDecoder().decode(init.body)
      : typeof init.body === 'string' ? init.body : null

    calls.push({
      url: input,
      method: init.method ?? 'GET',
      contentType: headers.get('content-type'),
      body,
    })

    const url = new URL(input)

    if (url.hostname === 'www.googleapis.com') {
      if (url.pathname.startsWith('/upload/')) {
        return json(options.uploadStatus ?? 200, { id: DRIVE_ID })
      }

      return json(200, options.metadata ?? OWN_DOC)
    }

    if (url.pathname.endsWith(':batchUpdate')) {
      const answer = batchAnswers.shift() ?? { status: 200, body: {} }

      return json(answer.status, answer.body)
    }

    return json(200, documents.length > 1 ? documents.shift() : documents[0])
  })

  return { calls, fetchImpl }
}

const logger = { set: vi.fn() }

function baseInput(fetchImpl: ReturnType<typeof createGoogle>['fetchImpl']) {
  return {
    db: fakeDb({ name: 'Plan.docx', externalId: DRIVE_ID }),
    kv: {} as never,
    userId: 7,
    fileId: FILE_ID,
    logger,
    fetchImpl,
  }
}

beforeEach(() => {
  mocks.token = { status: 'ok', accessToken: 'token-1' }
  logger.set.mockClear()
})

describe('editGoogleDoc', () => {
  it('sends the planned changes as suggestions with the read revision', async () => {
    const google = createGoogle({
      documents: [documentWith(['Hello world', 'Second line'], 'rev-1')],
    })

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [{
        type: 'replace',
        find: 'world',
        replaceWith: 'there',
        all: false,
      }],
    })

    expect(result).toMatchObject({ status: 'ok', suggestions: 1 })

    const batch = google.calls.find(call => call.url.endsWith(':batchUpdate'))
    const sent = JSON.parse(batch?.body ?? '{}')

    expect(batch?.method).toBe('POST')
    expect(batch?.url).toBe(
      `https://docs.googleapis.com/v1/documents/${DRIVE_ID}:batchUpdate`,
    )
    expect(sent.writeControl).toEqual({
      requiredRevisionId: 'rev-1',
      writeMode: 'SUGGEST',
    })
    expect(sent.requests).toHaveLength(2)

    const read = google.calls.find((call) => {
      return call.url.startsWith('https://docs.googleapis.com')
        && call.method === 'GET'
    })

    expect(read?.url).toContain('includeTabsContent=true')
    expect(read?.url).toContain('suggestionsViewMode=SUGGESTIONS_INLINE')
  })

  it('refuses a shared doc before reading it', async () => {
    const google = createGoogle({ metadata: { ...OWN_DOC, shared: true } })

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [{ type: 'delete', find: 'x' }],
    })

    expect(result).toMatchObject({ status: 'failed', code: 'not_own_unshared' })
    expect(google.calls).toHaveLength(1)
  })

  it.each([
    ['a doc that is not owned', { ownedByMe: false }, 'not_own_unshared'],
    ['a doc on a shared drive', { driveId: '0Drive' }, 'not_own_unshared'],
    ['a doc with an unstated sharing state', { shared: undefined }, 'not_own_unshared'],
    ['a read-only doc', { capabilities: { canEdit: false } }, 'no_edit_access'],
    ['a trashed doc', { trashed: true }, 'not_found'],
    ['a file that is not a Google Doc', { mimeType: 'text/plain' }, 'not_google_doc'],
  ])('refuses %s', async (_label, metadata, code) => {
    const google = createGoogle({ metadata: { ...OWN_DOC, ...metadata } })

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [{ type: 'delete', find: 'x' }],
    })

    expect(result).toMatchObject({ status: 'failed', code })
    expect(google.calls.some(call => call.url.includes(':batchUpdate')))
      .toBe(false)
  })

  it('reads and plans again once when the revision moved', async () => {
    const google = createGoogle({
      documents: [
        documentWith(['Hello world'], 'rev-1'),
        documentWith(['Intro', 'Hello world'], 'rev-2'),
      ],
      batchAnswers: [{ status: 400, body: MISMATCH }],
    })

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [{ type: 'delete', find: 'world' }],
    })

    expect(result).toMatchObject({ status: 'ok', replanned: true })

    const batches = google.calls.filter((call) => {
      return call.url.endsWith(':batchUpdate')
    })
    const second = JSON.parse(batches[1]?.body ?? '{}')

    expect(second.writeControl.requiredRevisionId).toBe('rev-2')
    expect(second.requests[0].deleteContentRange.range).toMatchObject({
      startIndex: 13,
      endIndex: 18,
    })
  })

  it('stops after a second revision move', async () => {
    const google = createGoogle({
      documents: [documentWith(['Hello world'], 'rev-1')],
      batchAnswers: [
        { status: 400, body: MISMATCH },
        { status: 400, body: MISMATCH },
      ],
    })

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [{ type: 'delete', find: 'world' }],
    })

    expect(result).toMatchObject({ status: 'failed', code: 'changed' })
  })

  it('names the change whose text is missing and sends nothing', async () => {
    const google = createGoogle({
      documents: [documentWith(['Hello world'], 'rev-1')],
    })

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [
        { type: 'delete', find: 'world' },
        { type: 'delete', find: 'absent' },
      ],
    })

    expect(result).toMatchObject({
      status: 'failed',
      code: 'not_found_text',
      changeIndex: 1,
    })
    expect(result.status === 'failed' && result.message)
      .toMatch(/^Change 2: /)
    expect(google.calls.some(call => call.url.includes(':batchUpdate')))
      .toBe(false)
  })

  it('refuses a file id that is not a picked Google copy', async () => {
    const google = createGoogle({})

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      db: fakeDb(null),
      changes: [{ type: 'delete', find: 'x' }],
    })

    expect(result).toMatchObject({ status: 'failed', code: 'not_found' })
    expect(google.calls).toHaveLength(0)
  })

  it('asks to reconnect when the token is gone', async () => {
    mocks.token = { status: 'needs_reauth' }

    const google = createGoogle({})

    const result = await editGoogleDoc({
      ...baseInput(google.fetchImpl),
      changes: [{ type: 'delete', find: 'x' }],
    })

    expect(result).toMatchObject({ status: 'failed', code: 'reauthorize' })
    expect(google.calls).toHaveLength(0)
  })
})

describe('replaceGoogleDocContent', () => {
  it('uploads Markdown over the Doc after the live check', async () => {
    const google = createGoogle({})

    const result = await replaceGoogleDocContent({
      ...baseInput(google.fetchImpl),
      content: '# Title\n\nNew text',
    })

    expect(result).toMatchObject({ status: 'ok' })

    const upload = google.calls.at(-1)

    expect(upload?.method).toBe('PATCH')
    expect(upload?.url).toContain(
      `https://www.googleapis.com/upload/drive/v3/files/${DRIVE_ID}`
      + '?uploadType=media',
    )
    expect(upload?.contentType).toBe('text/markdown; charset=utf-8')
    expect(upload?.body).toBe('# Title\n\nNew text')
  })

  it('never uploads over a shared doc', async () => {
    const google = createGoogle({ metadata: { ...OWN_DOC, shared: true } })

    const result = await replaceGoogleDocContent({
      ...baseInput(google.fetchImpl),
      content: 'New text',
    })

    expect(result).toMatchObject({ status: 'failed', code: 'not_own_unshared' })
    expect(google.calls.some(call => call.url.includes('/upload/')))
      .toBe(false)
  })
})
