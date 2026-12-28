import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const slug = 'split-answer'
const citations = {
  anthropic: {
    citations: [{
      type: 'web_search_result_location',
      url: 'https://example.com/beef',
    }],
  },
}

function plain(text: string) {
  return { type: 'text', text, state: 'done' }
}

function cited(text: string) {
  return { ...plain(text), providerMetadata: citations }
}

/** The shape of a saved Claude answer with web search (BES-851). */
const parts = [
  plain('Both cuts come from the back.\n\n- **Fat.** '),
  cited('Ribeye has about 18 to 22 percent of fat, striploin 8 to 12.'),
  plain(' '),
  cited('In ribeye the fat sits inside the steak, in striploin on its edge.'),
  plain('\n- **Taste.** Ribeye is richer and juicier, striploin has '),
  cited('a more direct taste of beef'),
  plain('.\n- **Texture.** Striploin is denser. It is also '),
  cited('tender, above all when the beef is well aged'),
  plain('.'),
  {
    type: 'source-url',
    sourceId: 'source-1',
    url: 'https://example.com/beef',
    title: 'Beef cuts',
  },
]

async function openChat(page: Page): Promise<Locator> {
  await page.route(`**/api/v1/chats/${slug}*`, async (route) => {
    await route.fulfill({
      json: {
        id: slug,
        slug,
        title: 'Split answer',
        activeResearchJob: null,
        messages: [
          {
            id: 'question',
            role: 'user',
            parts: [{ type: 'text', text: 'Ribeye or striploin?' }],
            tools: [],
            reasoning: 'off',
          },
          {
            id: 'answer',
            role: 'assistant',
            parts,
            tools: ['web_search'],
            reasoning: 'off',
          },
        ],
      },
    })
  })
  await page.goto('/chats/new')
  await waitForHydration(page)
  await page.evaluate((path) => {
    const root = document.querySelector('#__nuxt') as unknown as {
      __vue_app__: {
        config: {
          globalProperties: {
            $router: { push: (path: string) => Promise<unknown> }
          }
        }
      }
    }

    return root.__vue_app__.config.globalProperties.$router.push(path)
  }, `/chats/${slug}`)

  return page.locator('.bubble-blocks').last()
}

test.use({ viewport: { width: 390, height: 844 } })

test('a cited phrase stays inside its list item', async ({ page }) => {
  const bubble = await openChat(page)
  const items = bubble.locator('.js-message-text li')

  await expect(bubble.locator('.js-message-text')).toHaveCount(1)
  await expect(items).toHaveText([
    'Fat. Ribeye has about 18 to 22 percent of fat, striploin 8 to 12. '
    + 'In ribeye the fat sits inside the steak, in striploin on its edge.',
    'Taste. Ribeye is richer and juicier, striploin has a more direct taste '
    + 'of beef.',
    'Texture. Striploin is denser. It is also tender, above all when the '
    + 'beef is well aged.',
  ])
  await expect(bubble.getByText('Sources', { exact: false }).first())
    .toBeVisible()
})
