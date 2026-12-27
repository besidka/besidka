import { describe, expect, it } from 'vitest'
import { SPACE_HEADER, SPACE_UNAVAILABLE_CODE } from '#shared/utils/spaces'
import {
  isSpaceUnavailableResponse,
  withSpaceHeader,
} from '~/utils/space-request'

const ORIGIN = 'https://besidka.com'

function headerOf(init: RequestInit | undefined): string | null {
  return new Headers(init?.headers).get(SPACE_HEADER)
}

describe('withSpaceHeader', () => {
  it.each([
    '/api/v1/chats/new',
    `${ORIGIN}/api/v1/files?limit=1`,
    new URL(`${ORIGIN}/api/v1/files`),
    new Request(`${ORIGIN}/api/v1/files`),
  ])('names the space on a request to our own API: %s', (request) => {
    expect(headerOf(withSpaceHeader(request, undefined, '3', ORIGIN)))
      .toBe('3')
  })

  it('keeps the other options and headers', () => {
    const init = { method: 'POST', headers: { 'X-Other': '1' } }
    const result = withSpaceHeader('/api/v1/chats/new', init, '3', ORIGIN)
    const request = new Request(`${ORIGIN}/api/v1/files`, {
      headers: { 'X-Other': '2' },
    })
    const fromRequest = withSpaceHeader(request, undefined, '3', ORIGIN)

    expect(result).toMatchObject({ method: 'POST' })
    expect(new Headers(result?.headers).get('X-Other')).toBe('1')
    expect(init).toEqual({ method: 'POST', headers: { 'X-Other': '1' } })
    expect(new Headers(fromRequest?.headers).get('X-Other')).toBe('2')
  })

  it.each([
    'https://example.com/api/v1/chats',
    '//example.com/api/v1/chats',
    '/api/auth/session',
    '/api/v1/../auth/session',
    'http://[bad/api/v1/chats',
    new URL('https://example.com/api/v1/chats'),
  ])('leaves %s alone', (request) => {
    const init = { method: 'GET' }

    expect(withSpaceHeader(request, init, '3', ORIGIN)).toBe(init)
  })

  it('sends nothing for the personal space', () => {
    expect(withSpaceHeader('/api/v1/chats', undefined, null, ORIGIN))
      .toBeUndefined()
    expect(withSpaceHeader('/api/v1/chats', undefined, undefined, ORIGIN))
      .toBeUndefined()
  })

  it('keeps a space that the caller names', () => {
    const headers = { [SPACE_HEADER]: '7' }

    expect(headerOf(withSpaceHeader('/api/v1/chats', { headers }, '3', ORIGIN)))
      .toBe('7')
  })
})

describe('isSpaceUnavailableResponse', () => {
  it('reads the code of an answer, also a nested one', async () => {
    const response = Response.json(
      { code: SPACE_UNAVAILABLE_CODE },
      { status: 404 },
    )

    expect(await isSpaceUnavailableResponse(response)).toBe(true)
    expect(await response.json()).toEqual({ code: SPACE_UNAVAILABLE_CODE })
    expect(await isSpaceUnavailableResponse(Response.json(
      { data: { code: SPACE_UNAVAILABLE_CODE } },
      { status: 404 },
    ))).toBe(true)
  })

  it('is false for everything else', async () => {
    expect(await isSpaceUnavailableResponse(Response.json(
      { data: { code: 'other' } },
      { status: 404 },
    ))).toBe(false)
    expect(await isSpaceUnavailableResponse(
      new Response('Not found', { status: 404 }),
    )).toBe(false)
    expect(await isSpaceUnavailableResponse(
      Response.json({ code: SPACE_UNAVAILABLE_CODE }),
    )).toBe(false)
  })
})
