import { describe, expect, it, vi } from 'vitest'
import {
  buildGoogleDrivePickUrl,
  checkGoogleDrivePickAccount,
  consumeGoogleDrivePick,
  GOOGLE_DRIVE_PICK_KEY_PREFIX,
  GOOGLE_DRIVE_PICK_TTL_SECONDS,
  parsePickedFileIds,
} from '~~/server/utils/google/drive-pick'
import { createFakeConnectorKv } from '../../../../setup/helpers/connectors-oauth'

const CLIENT_ID = 'test-client.apps.googleusercontent.com'
const SUBJECT = '108000000000000000001'
const EMAIL = 'person@example.test'
const PICK_ID = 'p'.repeat(43)
const NOW = 1_700_000_000_000
const FILE_A = '1FileFileFileFileFileFileFile01'
const FILE_B = '1FileFileFileFileFileFileFile02'

interface FakeReply {
  status: number
  body: Record<string, unknown>
}

function fakeFetch(replies: {
  tokenInfo?: FakeReply
  about?: FakeReply
}) {
  const calls: Array<{ url: string, init: RequestInit }> = []
  const fetchImpl = vi.fn(async (input: string, init: RequestInit) => {
    calls.push({ url: input, init })

    const url = new URL(input)
    const reply = url.pathname === '/tokeninfo'
      ? replies.tokenInfo
      : replies.about

    return new Response(JSON.stringify(reply?.body ?? {}), {
      status: reply?.status ?? 404,
      headers: { 'content-type': 'application/json' },
    })
  })

  return { calls, fetchImpl }
}

function accountCheck(
  fetchImpl: ReturnType<typeof fakeFetch>['fetchImpl'],
  overrides: {
    googleSubject?: string | null
    googleEmail?: string | null
  } = {},
) {
  return checkGoogleDrivePickAccount({
    accessToken: 'fresh-access',
    clientId: CLIENT_ID,
    googleSubject: SUBJECT,
    googleEmail: EMAIL,
    ...overrides,
    fetchOptions: { fetchImpl },
  })
}

describe('drive-pick', () => {
  describe('buildGoogleDrivePickUrl', () => {
    function build(overrides: Partial<Parameters<
      typeof buildGoogleDrivePickUrl
    >[0]> = {}) {
      return new URL(buildGoogleDrivePickUrl({
        client: { clientId: CLIENT_ID },
        redirectUri: 'https://besidka.com/api/v1/google/oauth/callback',
        state: 'state-value-0123456789',
        codeChallenge: 'challenge',
        loginHint: SUBJECT,
        allowMultiple: true,
        fileIds: [],
        ...overrides,
      }))
    }

    it('asks for drive.file only, with consent and the one-pick trigger',
      () => {
        const params = build().searchParams

        expect(params.get('scope'))
          .toBe('https://www.googleapis.com/auth/drive.file')
        expect(params.get('prompt')).toBe('consent')
        expect(params.get('trigger_onepick')).toBe('true')
        expect(params.get('response_type')).toBe('code')
        expect(params.get('access_type')).toBe('online')
        expect(params.get('code_challenge_method')).toBe('S256')
        expect(params.get('code_challenge')).toBe('challenge')
        expect(params.get('login_hint')).toBe(SUBJECT)
        expect(params.get('allow_multiple')).toBe('true')
        expect(params.has('include_granted_scopes')).toBe(false)
        expect(params.has('file_ids')).toBe(false)
      })

    it('leaves out multiple selection, the hint and the files when unset',
      () => {
        const params = build({ allowMultiple: false, loginHint: null })
          .searchParams

        expect(params.has('allow_multiple')).toBe(false)
        expect(params.has('login_hint')).toBe(false)
        expect(params.get('prompt')).toBe('consent')
      })

    it('limits the Picker to the given files', () => {
      const params = build({ fileIds: [FILE_A, FILE_B] }).searchParams

      expect(params.get('file_ids')).toBe(`${FILE_A},${FILE_B}`)
    })
  })

  describe('parsePickedFileIds', () => {
    it('keeps valid ids once and at most five', () => {
      const ids = [FILE_A, FILE_A, 'bad id', '../x', FILE_B]

      expect(parsePickedFileIds(ids.join(','))).toEqual([FILE_A, FILE_B])

      const many = Array.from({ length: 7 }, (_value, index) => {
        return `1ManyManyManyManyManyManyMan0${index}`
      })

      expect(parsePickedFileIds(many.join(','))).toHaveLength(5)
    })

    it('answers nothing for a missing or oversized value', () => {
      expect(parsePickedFileIds(undefined)).toEqual([])
      expect(parsePickedFileIds(['a'])).toEqual([])
      expect(parsePickedFileIds(`${FILE_A},`.repeat(500))).toEqual([])
    })
  })

  describe('checkGoogleDrivePickAccount', () => {
    it('matches on the tokeninfo subject and keeps the token out of the URL',
      async () => {
        const google = fakeFetch({
          tokenInfo: { status: 200, body: { aud: CLIENT_ID, sub: SUBJECT } },
        })

        expect(await accountCheck(google.fetchImpl))
          .toEqual({ outcome: 'match', via: 'tokeninfo' })
        expect(google.calls).toHaveLength(1)
        expect(google.calls[0]!.url).not.toContain('fresh-access')
        expect(String(google.calls[0]!.init.body)).toContain('fresh-access')
      })

    it('refuses another subject', async () => {
      const google = fakeFetch({
        tokenInfo: { status: 200, body: { aud: CLIENT_ID, sub: 'someone' } },
      })

      expect(await accountCheck(google.fetchImpl))
        .toEqual({ outcome: 'mismatch', via: 'tokeninfo' })
    })

    it('refuses a token of another client', async () => {
      const google = fakeFetch({
        tokenInfo: { status: 200, body: { aud: 'other-client', sub: SUBJECT } },
      })

      expect(await accountCheck(google.fetchImpl))
        .toEqual({ outcome: 'mismatch', via: 'tokeninfo' })
    })

    it('falls back to the Drive email when tokeninfo has no subject',
      async () => {
        const google = fakeFetch({
          tokenInfo: { status: 200, body: { aud: CLIENT_ID } },
          about: {
            status: 200,
            body: { user: { emailAddress: 'Person@Example.TEST' } },
          },
        })

        expect(await accountCheck(google.fetchImpl))
          .toEqual({ outcome: 'match', via: 'about' })
        expect(google.calls[1]!.url)
          .toContain('/drive/v3/about?fields=user(permissionId,emailAddress)')
        expect(google.calls[1]!.url).not.toContain('fresh-access')
      })

    it('falls back to the Drive email when tokeninfo fails', async () => {
      const google = fakeFetch({
        tokenInfo: { status: 400, body: { error: 'invalid_token' } },
        about: { status: 200, body: { user: { emailAddress: 'x@y.test' } } },
      })

      expect(await accountCheck(google.fetchImpl))
        .toEqual({ outcome: 'mismatch', via: 'about' })
    })

    it('fails closed when nothing can be compared', async () => {
      const google = fakeFetch({
        tokenInfo: { status: 200, body: {} },
        about: { status: 200, body: { user: { emailAddress: EMAIL } } },
      })

      expect(await accountCheck(google.fetchImpl, {
        googleSubject: null,
        googleEmail: null,
      })).toEqual({ outcome: 'mismatch', via: 'about' })
    })

    it('answers unavailable when Drive cannot be asked', async () => {
      const google = fakeFetch({
        tokenInfo: { status: 500, body: {} },
        about: { status: 500, body: {} },
      })

      expect(await accountCheck(google.fetchImpl))
        .toEqual({ outcome: 'unavailable', via: 'about' })
    })
  })

  describe('consumeGoogleDrivePick', () => {
    function seed(
      kv: ReturnType<typeof createFakeConnectorKv>,
      value: Record<string, unknown>,
    ) {
      kv.values.set(
        `${GOOGLE_DRIVE_PICK_KEY_PREFIX}${PICK_ID}`,
        JSON.stringify(value),
      )
    }

    it('answers the ids once to their owner', async () => {
      const kv = createFakeConnectorKv()

      seed(kv, { userId: 7, fileIds: [FILE_A], createdAt: NOW })

      expect(await consumeGoogleDrivePick(kv as never, PICK_ID, 7, NOW))
        .toEqual([FILE_A])
      expect(await consumeGoogleDrivePick(kv as never, PICK_ID, 7, NOW))
        .toBeNull()
    })

    it('refuses another user without burning the pick', async () => {
      const kv = createFakeConnectorKv()

      seed(kv, { userId: 7, fileIds: [FILE_A], createdAt: NOW })

      expect(await consumeGoogleDrivePick(kv as never, PICK_ID, 8, NOW))
        .toBeNull()
      expect(kv.delete).not.toHaveBeenCalled()
      expect(await consumeGoogleDrivePick(kv as never, PICK_ID, 7, NOW))
        .toEqual([FILE_A])
    })

    it('refuses an expired pick even if KV still has it', async () => {
      const kv = createFakeConnectorKv()

      seed(kv, { userId: 7, fileIds: [FILE_A], createdAt: NOW })

      const later = NOW + GOOGLE_DRIVE_PICK_TTL_SECONDS * 1000 + 1

      expect(await consumeGoogleDrivePick(kv as never, PICK_ID, 7, later))
        .toBeNull()
    })

    it('refuses a malformed id or value without trusting it', async () => {
      const kv = createFakeConnectorKv()

      expect(await consumeGoogleDrivePick(kv as never, 'short', 7, NOW))
        .toBeNull()
      expect(kv.get).not.toHaveBeenCalled()

      seed(kv, { userId: 7, fileIds: ['../etc'], createdAt: NOW })

      expect(await consumeGoogleDrivePick(kv as never, PICK_ID, 7, NOW))
        .toBeNull()
    })
  })
})
