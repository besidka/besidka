import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const CACHED_PAGE_PATHS = [
  '/',
  '/byok',
  '/memory',
  '/privacy-policy',
  '/guides/openai-api-key',
]
const EVENTS_ENDPOINT_PATH = '/api/v1/events'

const PAYLOAD_SCRIPT_PATTERN = /<script[^>]*__NUXT_DATA__[^>]*>(.*?)<\/script>/s

function readPayloadUrls(body: string, path: string): string[] {
  const payload: unknown[] = JSON.parse(
    body.match(PAYLOAD_SCRIPT_PATTERN)?.[1] ?? '[]',
  )

  return payload.filter((value): value is string => {
    return typeof value === 'string'
      && (value === path || value.startsWith(`${path}?`))
  })
}

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

test.describe('cached public pages and the query string', () => {
  test.skip(!process.env.CI, 'Only the built Worker caches these pages')

  for (const path of CACHED_PAGE_PATHS) {
    test(`${path} is served without the query of any request`,
      async ({ request }) => {
        const firstMarker = `first-${randomUUID()}`
        const secondMarker = `second-${randomUUID()}`

        const firstResponse = await request.get(`${path}?probe=${firstMarker}`)
        const firstBody = await firstResponse.text()
        const secondResponse = await request.get(
          `${path}?probe=${secondMarker}`,
        )
        const secondBody = await secondResponse.text()

        expect(firstResponse.ok()).toBe(true)
        expect(secondResponse.ok()).toBe(true)
        expect(secondResponse.headers().etag)
          .toBe(firstResponse.headers().etag)
        expect(firstBody).not.toContain(firstMarker)
        expect(secondBody).not.toContain(firstMarker)
        expect(secondBody).not.toContain(secondMarker)
        expect(readPayloadUrls(secondBody, path)).toContain(path)
        expect(readPayloadUrls(secondBody, path).filter((url) => {
          return url.includes('?')
        })).toEqual([])
      })
  }

  test('a visitor keeps the campaign of their own link', async ({
    page,
    request,
  }) => {
    test.setTimeout(30_000)

    await request.get('/?utm_source=other&utm_campaign=other-campaign')

    const pageViewRequestPromise = page.waitForRequest((candidate) => {
      return candidate.method() === 'POST'
        && candidate.url().endsWith(EVENTS_ENDPOINT_PATH)
        && candidate.postDataJSON()?.event === 'landing_page_view'
    })

    await page.goto('/?utm_source=own&utm_campaign=own-campaign&probe=1')
    await waitForHydration(page)

    const pageViewRequest = await pageViewRequestPromise

    expect(pageViewRequest.postDataJSON().utm).toEqual({
      source: 'own',
      campaign: 'own-campaign',
    })
    await expect(page).toHaveURL(
      /\/\?utm_source=own&utm_campaign=own-campaign&probe=1$/,
    )
    await expect(page.getByTestId('landing-hero-primary-cta'))
      .toHaveAttribute('href', /utm_campaign=own-campaign/)
  })

  test('a visitor without a campaign gets none', async ({ page, request }) => {
    test.setTimeout(30_000)

    await request.get('/?utm_source=other&utm_campaign=other-campaign')

    const pageViewRequestPromise = page.waitForRequest((candidate) => {
      return candidate.method() === 'POST'
        && candidate.url().endsWith(EVENTS_ENDPOINT_PATH)
        && candidate.postDataJSON()?.event === 'landing_page_view'
    })

    await page.goto('/')
    await waitForHydration(page)

    const pageViewRequest = await pageViewRequestPromise

    expect(pageViewRequest.postDataJSON().utm).toBeUndefined()
    expect(new URL(page.url()).search).toBe('')
    await expect(page.getByTestId('landing-hero-primary-cta'))
      .not.toHaveAttribute('href', /utm_/)
  })
})
