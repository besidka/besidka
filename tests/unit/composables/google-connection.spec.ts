import { describe, expect, it } from 'vitest'
import type { NuxtApp } from '#app'
import {
  GOOGLE_CONNECTION_FETCH_KEY,
  buildGoogleFeatureSignature,
  getGoogleConnectionKey,
  readCachedConnection,
  readCachedConnectionForFeatures,
} from '../../../app/composables/google-connection'

const cached = { connection: null, canConnect: true, dedicatedClient: false }

function nuxtAppWith(data: Record<string, unknown>): NuxtApp {
  return {
    payload: { data },
    static: { data: {} },
  } as unknown as NuxtApp
}

describe('useGoogleConnection cache', () => {
  it('keeps the status of each space under a key of its own', () => {
    const keys = [null, undefined, '3', '4'].map(getGoogleConnectionKey)

    expect(keys).toEqual([
      GOOGLE_CONNECTION_FETCH_KEY,
      GOOGLE_CONNECTION_FETCH_KEY,
      `${GOOGLE_CONNECTION_FETCH_KEY}:3`,
      `${GOOGLE_CONNECTION_FETCH_KEY}:4`,
    ])
  })

  it('reuses the status fetched earlier in the session', () => {
    const nuxtApp = nuxtAppWith({ [GOOGLE_CONNECTION_FETCH_KEY]: cached })

    expect(readCachedConnection(
      GOOGLE_CONNECTION_FETCH_KEY,
      nuxtApp,
      { cause: 'initial' },
    )).toEqual(cached)
  })

  it('fetches again on a manual refresh', () => {
    const nuxtApp = nuxtAppWith({ [GOOGLE_CONNECTION_FETCH_KEY]: cached })

    expect(readCachedConnection(
      GOOGLE_CONNECTION_FETCH_KEY,
      nuxtApp,
      { cause: 'refresh:manual' },
    )).toBeUndefined()
  })
})

describe('useGoogleConnection feature signature', () => {
  const nuxtApp = nuxtAppWith({ [GOOGLE_CONNECTION_FETCH_KEY]: cached })

  function read(recorded: string | null, current: string) {
    return readCachedConnectionForFeatures(
      GOOGLE_CONNECTION_FETCH_KEY,
      nuxtApp,
      { cause: 'initial' },
      { recorded, current },
    )
  }

  it('builds one position per flag in a fixed order', () => {
    expect(buildGoogleFeatureSignature([true, false, true, false]))
      .toBe('1010')
    expect(buildGoogleFeatureSignature([false, false, false, false]))
      .toBe('0000')
  })

  it('keeps the cache while the google flags are unchanged', () => {
    expect(read('1100', '1100')).toEqual(cached)
  })

  it('misses the cache when any google flag changed', () => {
    expect(read('1000', '1100')).toBeUndefined()
    expect(read('1100', '1000')).toBeUndefined()
    expect(read('1100', '1101')).toBeUndefined()
    expect(read('1110', '1100')).toBeUndefined()
  })

  it('misses the cache when no signature was recorded', () => {
    expect(read(null, '1100')).toBeUndefined()
  })

  it('still fetches again on a manual refresh with an equal signature', () => {
    expect(readCachedConnectionForFeatures(
      GOOGLE_CONNECTION_FETCH_KEY,
      nuxtApp,
      { cause: 'refresh:manual' },
      { recorded: '1100', current: '1100' },
    )).toBeUndefined()
  })
})
