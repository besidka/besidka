import type { RequestEvent } from 'nuxt/server'
import { useRuntimeConfig } from '#app/nuxt'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createRefusalMarks,
  createSiteMarkReader,
  normalizeMailbox,
} from '~~/server/utils/site/usage-marks'

const DAY = '2027-01-10'
const EMAIL = 'person@example.com'

function setEncryptionKey(encryptionKey: string) {
  Object.assign(useRuntimeConfig(), { encryptionKey })
}

function read(address: string | null, email = EMAIL, day = DAY) {
  const headers = new Headers(address ? { 'cf-connecting-ip': address } : {})
  const event = {
    req: new Request('https://besidka.com', { headers }),
    headers,
    node: { req: { headers: Object.fromEntries(headers) } },
    context: {},
  } as unknown as RequestEvent

  return createSiteMarkReader(event, email)(day)
}

describe('normalizeMailbox', () => {
  it.each([
    [' Person@Example.com ', 'person@example.com'],
    ['person+free1@example.com', 'person@example.com'],
    ['first.last@example.com', 'first.last@example.com'],
    ['First.Last+a+b@gmail.com', 'firstlast@gmail.com'],
    ['firstlast@googlemail.com', 'firstlast@gmail.com'],
    ['+tag@example.com', '+tag@example.com'],
    ['no address', 'no address'],
  ])('%s', (email, mailbox) => {
    expect(normalizeMailbox(email)).toBe(mailbox)
  })
})

describe('createSiteMarkReader', () => {
  beforeEach(() => {
    setEncryptionKey('made-up')
  })

  it('gives a hash for each day that needs the key of the site', async () => {
    const marks = await read('192.0.2.1')

    expect(marks).toEqual(await read('192.0.2.1'))
    expect(marks.network).toMatch(/^[0-9a-f]{64}$/)
    expect(marks.mailbox).toMatch(/^[0-9a-f]{64}$/)

    const tomorrow = await read('192.0.2.1', EMAIL, '2027-01-11')

    setEncryptionKey('another')

    const elsewhere = await read('192.0.2.1')

    expect(new Set([
      ...Object.values(marks),
      ...Object.values(tomorrow),
      ...Object.values(elsewhere),
    ]).size).toBe(6)
  })

  it('makes no hash without the key of the site', async () => {
    setEncryptionKey('')

    await expect(read('192.0.2.1')).rejects.toMatchObject({ status: 503 })
  })

  it.each([
    ['one home on IPv6', '2001:db8:1:2::1', '2001:db8:1:2:ffff::9', true],
    ['two homes on IPv6', '2001:db8:1:2::1', '2001:db8:1:3::1', false],
    ['two addresses on IPv4', '192.0.2.1', '192.0.2.2', false],
    ['one address, written in two ways', '192.0.2.1', '::ffff:192.0.2.1', true],
    ['two requests without an address', null, null, true],
  ])('%s', async (_name, first, second, isSame) => {
    expect((await read(first)).network === (await read(second)).network)
      .toBe(isSame)
  })
})

describe('createRefusalMarks', () => {
  it('names a model of one person on one day', async () => {
    setEncryptionKey('made-up')

    const [haiku, sonnet] = await createRefusalMarks(DAY, 1, [
      'claude-haiku-5-5', 'claude-sonnet-5-6',
    ])
    const [again] = await createRefusalMarks(DAY, 1, ['claude-haiku-5-5'])
    const [another] = await createRefusalMarks(DAY, 2, ['claude-haiku-5-5'])
    const [tomorrow] = await createRefusalMarks('2027-01-11', 1, [
      'claude-haiku-5-5',
    ])

    expect(haiku).toMatch(/^[0-9a-f]{64}$/)
    expect(again).toBe(haiku)
    expect(new Set([haiku, sonnet, another, tomorrow]).size).toBe(4)
  })
})
