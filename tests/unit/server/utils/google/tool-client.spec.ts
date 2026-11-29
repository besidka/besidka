import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import type { GoogleConnectionRecord } from '~~/server/utils/google/store'

const mocks = vi.hoisted(() => ({
  readGoogleConnection: vi.fn(),
  checkGoogleByoAccess: vi.fn(),
}))

vi.mock('~~/server/utils/google/store', () => ({
  readGoogleConnection: mocks.readGoogleConnection,
}))

vi.mock('~~/server/utils/google/byo-access', () => ({
  checkGoogleByoAccess: mocks.checkGoogleByoAccess,
}))

const {
  catalogGoogleToolClients,
  resolveGoogleToolClients,
} = await import('~~/server/utils/google/tool-client')

const LIST = 'google__drive_list_picked'
const READ = 'google__drive_read_file'
const SAVE = 'google__drive_save_file'
const SEARCH = 'google__drive_search'
const SUBJECT = 'google-subject-1'
const db = {} as ReturnType<typeof useDb>

function connection(
  clientMode: 'besidka' | 'byo',
  patch: Partial<GoogleConnectionRecord> = {},
): GoogleConnectionRecord {
  return {
    id: `${clientMode}-connection`,
    userId: 7,
    clientMode,
    status: 'active',
    googleSubject: SUBJECT,
    googleEmail: 'person@example.test',
    grantedScopes: clientMode === 'besidka'
      ? [GOOGLE_SCOPES.driveFile]
      : [GOOGLE_SCOPES.driveReadonly, GOOGLE_SCOPES.drive],
    ...patch,
  } as GoogleConnectionRecord
}

function seedConnections(
  besidka: GoogleConnectionRecord | null,
  byo: GoogleConnectionRecord | null,
) {
  mocks.readGoogleConnection.mockImplementation(async (
    _db: unknown,
    _userId: number,
    clientMode: string,
  ) => {
    return clientMode === 'byo' ? byo : besidka
  })
}

function createLogger() {
  return { set: vi.fn() }
}

describe('resolveGoogleToolClients', () => {
  beforeEach(() => {
    mocks.readGoogleConnection.mockReset()
    mocks.checkGoogleByoAccess.mockReset()
    mocks.checkGoogleByoAccess.mockResolvedValue('allowed')
    seedConnections(connection('besidka'), connection('byo'))
  })

  it('makes no query for a user without the own client flag', async () => {
    const logger = createLogger()
    const clients = await resolveGoogleToolClients({
      db,
      userId: 7,
      logger,
      byoActive: false,
    })

    expect(clients.ownClient).toBe('no-flag')
    expect(clients.clientOf(LIST)).toBe('besidka')
    expect(mocks.readGoogleConnection).not.toHaveBeenCalled()
    expect(mocks.checkGoogleByoAccess).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith({
      attributes: { google: { driveToolClient: 'no-flag' } },
    })
  })

  it('runs list, read and save on the own client when every condition '
    + 'holds', async () => {
    const clients = await resolveGoogleToolClients({ db, userId: 7 })

    expect(clients.ownClient).toBe('usable')
    expect(clients.clientOf(LIST)).toBe('byo')
    expect(clients.clientOf(READ)).toBe('byo')
    expect(clients.clientOf(SAVE)).toBe('byo')
    expect(clients.tokenOf(READ)).toEqual({
      clientMode: 'byo',
      requiredScopes: [GOOGLE_SCOPES.driveReadonly],
      expectedGoogleSubject: SUBJECT,
    })
    expect(clients.tokenOf(SAVE)).toEqual({
      clientMode: 'byo',
      requiredScopes: [GOOGLE_SCOPES.drive],
      expectedGoogleSubject: SUBJECT,
    })
  })

  it('runs the reads on the own client and the save on Besidka\'s with '
    + 'drive.readonly only', async () => {
    seedConnections(
      connection('besidka'),
      connection('byo', { grantedScopes: [GOOGLE_SCOPES.driveReadonly] }),
    )

    const clients = await resolveGoogleToolClients({ db, userId: 7 })

    expect(clients.ownClient).toBe('usable')
    expect(clients.clientOf(READ)).toBe('byo')
    expect(clients.clientOf(SAVE)).toBe('besidka')
    expect(clients.tokenOf(SAVE)).toEqual({
      clientMode: 'besidka',
      requiredScopes: [GOOGLE_SCOPES.driveFile],
    })
  })

  it('asks for drive when the own client grants only drive', async () => {
    seedConnections(
      connection('besidka'),
      connection('byo', { grantedScopes: [GOOGLE_SCOPES.drive] }),
    )

    const clients = await resolveGoogleToolClients({ db, userId: 7 })

    expect(clients.tokenOf(READ)).toEqual({
      clientMode: 'byo',
      requiredScopes: [GOOGLE_SCOPES.drive],
      expectedGoogleSubject: SUBJECT,
    })
  })

  it.each([
    ['none', null],
    ['revoked', connection('byo', { status: 'revoked' })],
    ['needs_reauth', connection('byo', { status: 'needs_reauth' })],
  ] as const)('keeps Besidka\'s client when the own connection is %s',
    async (state, byo) => {
      seedConnections(connection('besidka'), byo)

      const clients = await resolveGoogleToolClients({ db, userId: 7 })

      expect(clients.ownClient).toBe(state)
      expect(clients.clientOf(LIST)).toBe('besidka')
      expect(clients.tokenOf(READ).clientMode).toBe('besidka')
      expect(mocks.checkGoogleByoAccess).not.toHaveBeenCalled()
    })

  it.each(['not-eligible', 'flag-off'] as const)(
    'keeps Besidka\'s client when the gate answers %s',
    async (verdict) => {
      mocks.checkGoogleByoAccess.mockResolvedValue(verdict)

      const clients = await resolveGoogleToolClients({ db, userId: 7 })

      expect(clients.ownClient).toBe(verdict)
      expect(clients.clientOf(SAVE)).toBe('besidka')
    },
  )

  it('keeps Besidka\'s client when the own client has no Drive scope',
    async () => {
      seedConnections(
        connection('besidka'),
        connection('byo', { grantedScopes: [GOOGLE_SCOPES.gmailReadonly] }),
      )

      const clients = await resolveGoogleToolClients({ db, userId: 7 })

      expect(clients.ownClient).toBe('no-scope')
      expect(clients.clientOf(READ)).toBe('besidka')
    })

  it.each([
    ['no Besidka connection', null],
    ['Besidka needs a reconnect', connection('besidka', {
      status: 'needs_reauth',
    })],
    ['Besidka without drive.file', connection('besidka', {
      grantedScopes: [],
    })],
  ])('keeps Besidka\'s client with %s', async (_label, besidka) => {
    seedConnections(besidka, connection('byo'))

    const clients = await resolveGoogleToolClients({ db, userId: 7 })

    expect(clients.ownClient).toBe('besidka-not-active')
    expect(clients.clientOf(LIST)).toBe('besidka')
  })

  it.each([
    ['different accounts', 'google-subject-2', SUBJECT],
    ['an unknown own account', null, SUBJECT],
    ['an unknown Besidka account', SUBJECT, null],
  ])('keeps Besidka\'s client for %s', async (_label, byoSubject, subject) => {
    seedConnections(
      connection('besidka', { googleSubject: subject }),
      connection('byo', { googleSubject: byoSubject }),
    )

    const clients = await resolveGoogleToolClients({ db, userId: 7 })

    expect(clients.ownClient).toBe('other-account')
    expect(clients.clientOf(READ)).toBe('besidka')
    expect(clients.grantedScopes).toEqual([])
  })

  it('reuses the rows and the gate verdict a caller already has',
    async () => {
      const clients = await resolveGoogleToolClients({
        db,
        userId: 7,
        besidka: connection('besidka'),
        byo: connection('byo'),
        verdict: 'allowed',
      })

      expect(clients.ownClient).toBe('usable')
      expect(mocks.readGoogleConnection).not.toHaveBeenCalled()
      expect(mocks.checkGoogleByoAccess).not.toHaveBeenCalled()
    })

  it('reads a given null row as no connection', async () => {
    const clients = await resolveGoogleToolClients({
      db,
      userId: 7,
      byo: null,
    })

    expect(clients.ownClient).toBe('none')
    expect(mocks.readGoogleConnection).not.toHaveBeenCalled()
  })

  it('passes the send\'s feature state to the gate', async () => {
    const featureState = { rules: {}, userState: null, userId: 7 }

    await resolveGoogleToolClients({
      db,
      userId: 7,
      featureState: featureState as never,
    })

    expect(mocks.checkGoogleByoAccess).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, featureState }),
    )
  })

  it('always runs an own-client tool on the own client', async () => {
    const clients = await resolveGoogleToolClients({
      db,
      userId: 7,
      byoActive: false,
    })

    expect(clients.clientOf(SEARCH)).toBe('byo')
  })

  it('logs the state only, never an id or an email', async () => {
    const logger = createLogger()

    await resolveGoogleToolClients({ db, userId: 7, logger })

    expect(JSON.stringify(logger.set.mock.calls)).not.toContain(SUBJECT)
    expect(JSON.stringify(logger.set.mock.calls))
      .not.toContain('person@example.test')
    expect(logger.set).toHaveBeenCalledWith({
      attributes: { google: { driveToolClient: 'usable' } },
    })
  })
})

describe('catalogGoogleToolClients', () => {
  it('keeps every picked-file tool on Besidka\'s drive.file client', () => {
    const clients = catalogGoogleToolClients()

    for (const toolName of [LIST, READ, SAVE]) {
      expect(clients.clientOf(toolName)).toBe('besidka')
      expect(clients.tokenOf(toolName)).toEqual({
        clientMode: 'besidka',
        requiredScopes: [GOOGLE_SCOPES.driveFile],
      })
    }
  })
})
