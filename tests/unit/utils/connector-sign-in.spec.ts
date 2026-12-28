import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildConnectorSignInPath,
  getWaitingConnectors,
  readConnectorReturnPath,
  saveConnectorReturn,
  takeConnectorReturn,
} from '../../../app/utils/connector-sign-in'

const CHAT_PATH = '/chats/01kd4z8q3v7m2n5p6r9s0t1w2x'

function createListed(id: string, connectionId: string | null = null) {
  return {
    id, title: id, host: 'mcp.example.com', presetId: null, connectionId,
  }
}

describe('the sign-in to a connector of an organization', () => {
  beforeEach(() => {
    const values = new Map<string, string>()

    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('waits for a first sign-in and for one that ended', () => {
    const notice = {
      organizationName: 'Acme',
      rule: 'listed' as const,
      listed: [
        createListed('1'),
        createListed('2', 'ready'),
        createListed('3', 'ended'),
      ],
      refusals: {},
    }

    expect(getWaitingConnectors(notice, [
      { id: 'ready', status: 'ready' },
      { id: 'ended', status: 'needs-auth' },
    ]).map(({ id }) => id)).toEqual(['1', '3'])
    expect(getWaitingConnectors(null, [])).toEqual([])
  })

  it('builds a link to the page with the way back and the space', () => {
    expect(buildConnectorSignInPath('5')).toBe('/chats/connectors?sign-in=5')
    expect(buildConnectorSignInPath('5', {
      returnTo: CHAT_PATH, spaceId: '3',
    })).toBe(
      `/chats/connectors?sign-in=5&return=${
        encodeURIComponent(CHAT_PATH)
      }&space=3`,
    )
  })

  it.each([
    CHAT_PATH,
    '/chats/new',
    '/organizations/acme/connectors',
  ])('goes back to %s', (path) => {
    expect(readConnectorReturnPath(path)).toBe(path)
  })

  it.each([
    'https://evil.example/chats/new',
    '//evil.example/chats/new',
    '/chats/new?x=1',
    '/chats/../admin',
    '/organizations/acme/connectors/../keys',
    '/admin',
    '',
    undefined,
    ['/chats/new'],
  ])('never goes to %s', (path) => {
    expect(readConnectorReturnPath(path)).toBeNull()
  })

  it('remembers the way back once, for this connector only', () => {
    saveConnectorReturn('5', CHAT_PATH)
    expect(takeConnectorReturn('6')).toBeNull()
    expect(takeConnectorReturn('5')).toBeNull()

    saveConnectorReturn('5', CHAT_PATH)
    expect(takeConnectorReturn('5')).toBe(CHAT_PATH)
    expect(takeConnectorReturn('5')).toBeNull()

    saveConnectorReturn('5', CHAT_PATH)
    saveConnectorReturn('5', null)
    expect(takeConnectorReturn('5')).toBeNull()
  })

  it('checks a stored path again and works without a storage', () => {
    sessionStorage.setItem(
      'connector-sign-in:return',
      JSON.stringify(['5', 'https://evil.example']),
    )
    expect(takeConnectorReturn('5')).toBeNull()

    vi.stubGlobal('sessionStorage', undefined)
    expect(() => saveConnectorReturn('5', CHAT_PATH)).not.toThrow()
    expect(takeConnectorReturn('5')).toBeNull()
  })
})
