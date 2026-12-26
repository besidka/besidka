import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

/**
 * One rule for every bubble (docs/ui/bubble-spacing.md): the same visible
 * space to every edge, and the same space between any two blocks. A case that
 * needs another space says why.
 */
const EDGE_SPACE = 16
const BLOCK_SPACE = 24
/** Texts that follow each other are one text. */
const TEXT_SPACE = 16
const TOLERANCE = 2.5
/**
 * A lone ghost button shows only its text. It ends 4 px higher than other
 * items, so that its hover background stays off the edge of the bubble.
 */
const GHOST_BUTTON_SPACE = 20
/** The parts of the font size that Nunito leaves around its letters. */
const FONT_DESCENT = 0.353
const FONT_ASCENT = 0.306

interface FixtureMessage {
  id: string
  role: 'user' | 'assistant'
  parts: Record<string, unknown>[]
  metadata?: Record<string, unknown>
}

const TEXT = 'An answer with enough words to wrap on a phone screen, so that '
  + 'the end of its last line is easy to compare with other bubbles.'

function text(value: string) {
  return { type: 'text', text: value }
}

const sources = Array.from({ length: 4 }, (_, index) => ({
  type: 'source-url',
  sourceId: `source-${index}`,
  url: `https://example.com/${index}`,
  title: `Source ${index}`,
}))

const reasoning = {
  type: 'reasoning',
  text: '**Step one**\n\nLooking at the question.',
  state: 'done',
}

const googleNote = {
  type: 'data-google-tools-withheld',
  data: { reason: 'model_may_not_receive_google_data' },
}
const connectorsNote = {
  type: 'data-connectors-notice',
  data: { lines: ['Example connector is not available.'] },
}
const omittedFiles = {
  type: 'data-omitted-context-files',
  data: {
    files: [{
      filename: 'notes.pdf',
      mediaType: 'application/pdf',
      reason: 'over-limit',
    }],
  },
}
const skippedFiles = {
  type: 'data-code-execution-files',
  data: {
    savedCount: 1,
    skipped: [{ filename: 'big.csv', reason: 'too-large' }],
  },
}
const stopped = {
  type: 'data-reply-stopped',
  data: { stoppedAt: '2026-01-01T00:00:00.000Z' },
}
const documentCard = {
  type: 'data-document',
  data: {
    documentId: '01HZXAAAAAAAAAAAAAAAAAAAAA',
    format: 'pdf',
    title: 'Report',
    specVersion: 1,
    status: 'spec_ready',
  },
}
const artifactId = 'bubbleSpacingArtifact'
/** No `xmlns` and an open tag: HTML shows it, an image file would not. */
const SVG_SOURCE = '<svg viewBox="0 0 4 3"><circle cx=2 cy=1 r=1></svg>'
const svgArtifact = {
  type: 'data-artifact',
  data: { artifactId, version: 1, kind: 'svg', title: 'Sun' },
}
const pageArtifact = {
  type: 'data-artifact',
  data: { artifactId, version: 2, kind: 'html', title: 'Page' },
}
const research = {
  type: 'data-research',
  data: {
    provider: 'google',
    level: 'fast',
    modelId: 'deep-research-preview-04-2026',
    durationMs: 60_000,
  },
}
const skill = {
  type: 'data-skill-invocation',
  data: { skillId: 'skill', name: 'writing-style', version: 1 },
}
const file = {
  type: 'file',
  mediaType: 'text/plain',
  filename: 'notes.txt',
  url: '/files/01HZXAAAAAAAAAAAAAAAAAAAAA.txt',
}
const driveFile = {
  type: 'data-drive-file',
  data: {
    driveFileId: 'abcdefghij1234567890',
    name: 'Plan',
    mimeType: 'text/markdown',
    link: 'https://drive.google.com/open?id=abcdefghij1234567890',
  },
}
const error = {
  type: 'text',
  text: 'Failed',
  error: { code: 'provider-auth', message: 'The key was rejected.' },
}
const codeBlock = text('```js\nconst a = 1\n```')
const searched = {
  usage: {
    model: 'gpt-5-mini',
    provider: 'openai',
    inputTokens: 1,
    outputTokens: 2,
    totalTokens: 3,
    autoWebSearch: 'searched',
  },
}

const twoSteps = {
  ...reasoning,
  text: '**Step one**\n\nLooking at the question.\n\n'
    + '**Step two**\n\nWriting the answer.',
}
const untitledStep = { ...reasoning, text: 'Thinking without a title.' }
const searchStep = {
  type: 'tool-web_search',
  toolCallId: 'search',
  state: 'output-available',
  input: { query: 'battery' },
  output: { results: [] },
}

const combinations: FixtureMessage[] = [
  { id: 'two-steps', role: 'assistant', parts: [twoSteps] },
  { id: 'two-steps-text', role: 'assistant', parts: [twoSteps, text(TEXT)] },
  { id: 'untitled-step', role: 'assistant', parts: [untitledStep] },
  {
    id: 'untitled-step-text',
    role: 'assistant',
    parts: [untitledStep, text(TEXT)],
  },
  {
    id: 'search-step-text',
    role: 'assistant',
    parts: [reasoning, searchStep, text(TEXT)],
  },
  {
    id: 'google-reasoning-text-sources-chip',
    role: 'assistant',
    parts: [googleNote, reasoning, text(TEXT), ...sources],
    metadata: searched,
  },
  {
    id: 'all-notes',
    role: 'assistant',
    parts: [
      omittedFiles,
      googleNote,
      reasoning,
      text(TEXT),
      skippedFiles,
      ...sources,
      stopped,
    ],
  },
  {
    id: 'connectors-google',
    role: 'assistant',
    parts: [connectorsNote, googleNote, text(TEXT)],
  },
  {
    id: 'connectors-list',
    role: 'assistant',
    parts: [connectorsNote, text('- one\n- two'), documentCard],
  },
  {
    id: 'reasoning-code-sources',
    role: 'assistant',
    parts: [reasoning, codeBlock, ...sources],
  },
  {
    id: 'text-card-chip',
    role: 'assistant',
    parts: [text(TEXT), documentCard],
    metadata: searched,
  },
  {
    id: 'text-svg-artifact',
    role: 'assistant',
    parts: [reasoning, text(TEXT), svgArtifact, pageArtifact],
  },
  { id: 'svg-artifact', role: 'assistant', parts: [svgArtifact] },
  { id: 'page-artifact', role: 'assistant', parts: [pageArtifact, text(TEXT)] },
  {
    id: 'research',
    role: 'assistant',
    parts: [research, reasoning, text(TEXT), ...sources],
  },
  {
    id: 'text-error',
    role: 'assistant',
    parts: [reasoning, text(TEXT), error],
  },
  {
    id: 'split-text',
    role: 'assistant',
    parts: [text(TEXT), { type: 'step-start' }, text(TEXT)],
  },
  {
    id: 'text-chip-feedback',
    role: 'assistant',
    parts: [text(TEXT)],
    metadata: { usage: { ...searched.usage, autoWebSearch: 'skipped' } },
  },
  { id: 'drive-text', role: 'user', parts: [driveFile, text(TEXT)] },
  { id: 'file-text', role: 'user', parts: [file, text(TEXT)] },
  { id: 'skill-text', role: 'user', parts: [skill, text(TEXT)] },
  { id: 'file-skill-text', role: 'user', parts: [file, skill, text(TEXT)] },
]

const messages: FixtureMessage[] = [
  { id: 'user-text', role: 'user', parts: [text('Hello')] },
  { id: 'user-list', role: 'user', parts: [text('Do:\n\n- one\n- two')] },
  { id: 'user-skill', role: 'user', parts: [skill] },
  { id: 'text', role: 'assistant', parts: [text(TEXT)] },
  {
    id: 'nested-list',
    role: 'assistant',
    parts: [text(`${TEXT}\n\n1. one\n   - inner\n   - last`)],
  },
  {
    id: 'code',
    role: 'assistant',
    parts: [text(`${TEXT}\n\n\`\`\`js\nconst a = 1\n\`\`\``)],
  },
  {
    id: 'list-code',
    role: 'assistant',
    parts: [text('- one\n  - inner\n\n    ```js\n    const a = 1\n    ```')],
  },
  {
    id: 'list-quote',
    role: 'assistant',
    parts: [text('- one\n- two\n\n  > A quote')],
  },
  {
    id: 'list-table',
    role: 'assistant',
    parts: [text('- one\n- two\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |')],
  },
  {
    id: 'list-code-inside',
    role: 'assistant',
    parts: [text('- one\n  - inner\n\n    ```js\n    const a = 1\n    ```\n- two')],
  },
  { id: 'sources', role: 'assistant', parts: [text(TEXT), ...sources] },
  {
    id: 'skipped-files',
    role: 'assistant',
    parts: [text(TEXT), skippedFiles],
  },
  { id: 'reasoning', role: 'assistant', parts: [reasoning] },
  {
    id: 'stopped',
    role: 'assistant',
    parts: [reasoning, stopped],
  },
  ...combinations,
  { id: 'research-question', role: 'user', parts: [text('Batteries')] },
]

const researchJob = {
  publicId: 'research-job',
  status: 'running',
  provider: 'google',
  level: 'fast',
  modelId: 'deep-research',
  startedAt: Date.now(),
  error: null,
  resultMessageId: null,
  userMessageId: 'research-question',
  answers: null,
}

async function openFixture(page: Page): Promise<void> {
  await page.route(`**/api/v1/artifacts/${artifactId}/versions/1`, (route) => {
    return route.fulfill({
      json: {
        ...svgArtifact.data,
        content: SVG_SOURCE,
      },
    })
  })
  await page.route('**/api/v1/chats/bubble-spacing/research*', async (route) => {
    await route.fulfill({ json: { job: researchJob } })
  })
  await page.route('**/api/v1/chats/bubble-spacing*', async (route) => {
    await route.fulfill({
      json: {
        id: 'bubble-spacing',
        slug: 'bubble-spacing',
        title: 'Bubble spacing',
        activeResearchJob: researchJob,
        messages: messages.map((message) => {
          return { ...message, tools: [], reasoning: 'off' }
        }),
      },
    })
  })
  await page.goto('/chats/new')
  await waitForHydration(page)
  await page.evaluate(() => {
    const root = document.querySelector('#__nuxt') as unknown as {
      __vue_app__: {
        config: {
          globalProperties: {
            $router: { push: (path: string) => Promise<unknown> }
          }
        }
      }
    }

    return root.__vue_app__.config.globalProperties.$router
      .push('/chats/bubble-spacing')
  })
  await expect(page.getByTestId('research-cancel')).toBeVisible()
}

interface BubbleSpaces {
  top: number
  bottom: number
  between: { blocks: string, space: number, isText: boolean }[]
}

/**
 * The visible spaces of each bubble: from its edges to the first and the last
 * thing it shows, and between its blocks. What a person sees is the letters of
 * a text, and the edge of a box that has a color.
 */
async function measureBubbles(bubbles: Locator): Promise<BubbleSpaces[]> {
  return bubbles.evaluateAll((bubbles, { ascent, descent }) => {
    function isPainted(element: Element): boolean {
      const { backgroundColor } = getComputedStyle(element)

      return /^(IMG|svg|VIDEO|BLOCKQUOTE)$/i.test(element.tagName)
        || element.classList.contains('table-scroller')
        || !/(, 0\)|\/ 0\))$/.test(backgroundColor)
    }

    function getEdges(root: Element): { top: number, bottom: number } | null {
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      )
      let top = Number.POSITIVE_INFINITY
      let bottom = Number.NEGATIVE_INFINITY
      let node: Node | null = root

      for (; node; node = walker.nextNode()) {
        const isText = node.nodeType === Node.TEXT_NODE
        const element = (isText ? node.parentElement : node) as Element

        if (
          !element.checkVisibility()
          || element.closest('dialog, .sr-only')
          || (isText ? !node.textContent?.trim() : !isPainted(element))
        ) {
          continue
        }

        const range = document.createRange()

        range.selectNodeContents(node)

        const fontSize = parseFloat(getComputedStyle(element).fontSize)
        const rects = isText
          ? [...range.getClientRects()]
          : [element.getBoundingClientRect()]

        for (const rect of rects) {
          if (rect.width > 1) {
            top = Math.min(top, rect.top + (isText ? ascent * fontSize : 0))
            bottom = Math.max(
              bottom,
              rect.bottom - (isText ? descent * fontSize : 0),
            )
          }
        }
      }

      return Number.isFinite(top) ? { top, bottom } : null
    }

    return bubbles.map((bubble) => {
      const box = bubble.getBoundingClientRect()
      const blocks = [...bubble.children].flatMap((element) => {
        const edges = getEdges(element)
        const isText = Boolean(element.querySelector('.js-message-text'))
        const name = element.textContent?.trim().slice(0, 16) ?? ''

        return edges ? [{ ...edges, isText, name }] : []
      })

      return {
        top: (blocks[0]?.top ?? 0) - box.top,
        bottom: box.bottom - (blocks.at(-1)?.bottom ?? 0),
        between: blocks.slice(1).map((block, index) => {
          const previous = blocks[index]!

          return {
            blocks: `"${previous.name}" and "${block.name}"`,
            space: block.top - previous.bottom,
            isText: previous.isText && block.isText,
          }
        }),
      }
    })
  }, { ascent: FONT_ASCENT, descent: FONT_DESCENT })
}

interface ExpectedBubble {
  name: string
  bottom?: number
}

async function expectEvenSpacing(
  bubbles: Locator,
  expected: ExpectedBubble[],
): Promise<void> {
  await expect.poll(async () => {
    const spaces = await measureBubbles(bubbles)

    return expected.flatMap((bubble, index) => {
      const measured = spaces[index]

      if (!measured) {
        return [`${bubble.name}: not shown`]
      }

      const checks = [
        { place: 'top', space: measured.top, wanted: EDGE_SPACE },
        {
          place: 'bottom',
          space: measured.bottom,
          wanted: bubble.bottom ?? EDGE_SPACE,
        },
        ...measured.between.map((gap) => {
          return {
            place: `between ${gap.blocks}`,
            space: gap.space,
            wanted: gap.isText ? TEXT_SPACE : BLOCK_SPACE,
          }
        }),
      ]

      return checks
        .filter(({ space, wanted }) => Math.abs(space - wanted) > TOLERANCE)
        .map(({ place, space }) => {
          return `${bubble.name}, ${place}: ${space.toFixed(1)} px`
        })
    })
  }).toEqual([])
}

/** The rows to tap (Sources, Reasoning process) that lie over another row. */
async function getRowProblems(page: Page, minHeight: number) {
  return page.locator('.chat-bubble').evaluateAll((bubbles, minHeight) => {
    return bubbles.flatMap((bubble) => {
      const rows = [...bubble.querySelectorAll('.chat-row-label')]
        .map(row => row.getBoundingClientRect())
      const small = rows.filter(row => row.height < minHeight - 0.5)
      const overlapping = rows.filter((row, index) => {
        return index > 0 && rows[index - 1]!.bottom > row.top + 0.5
      })

      return [
        ...small.map(row => `${row.height} px high`),
        ...overlapping.map(row => `overlap at ${row.top}`),
      ]
    })
  }, minHeight)
}

test.describe.configure({ timeout: 30_000 })

const screens = [
  {
    name: 'desktop',
    use: { viewport: { width: 1440, height: 900 }, hasTouch: false },
  },
  {
    name: 'touch',
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]

for (const screen of screens) {
  test.describe(screen.name, () => {
    test.use(screen.use)

    test('every bubble has the same space around its blocks', async ({ page }) => {
      await openFixture(page)
      await expectEvenSpacing(page.locator('.chat-bubble'), [
        ...messages.map(message => ({ name: message.id })),
        { name: 'running research', bottom: GHOST_BUTTON_SPACE },
      ])
      expect(await getRowProblems(page, screen.use.hasTouch ? 48 : 0))
        .toEqual([])
    })

    test('an open row keeps the space around its block', async ({ page }) => {
      await openFixture(page)
      await page.locator('.chat-bubble summary.chat-row-label')
        .evaluateAll((rows) => {
          for (const row of rows as HTMLElement[]) {
            row.click()
          }
        })

      const expected = messages.map(message => ({ name: message.id }))

      await expectEvenSpacing(page.locator('.chat-bubble'), expected)

      const lastSteps = page.locator(
        '.reasoning-steps > li:last-child > details:not([open]) > summary',
      )

      expect(await lastSteps.count()).toBeGreaterThan(0)
      await lastSteps.evaluateAll((steps) => {
        for (const step of steps as HTMLElement[]) {
          step.click()
        }
      })
      await expectEvenSpacing(page.locator('.chat-bubble'), expected)
    })

    test('an SVG artifact shows its image in the card', async ({ page }) => {
      await openFixture(page)

      const preview = page.getByTestId('artifact-card-preview').last()

      await preview.scrollIntoViewIfNeeded()
      await expect.poll(() => {
        return preview.locator('img').evaluate((image) => {
          return (image as HTMLImageElement).naturalWidth
        })
      }).toBeGreaterThan(0)
      await expect(preview.locator('.skeleton')).toHaveCount(0)
    })

    test('home page bubbles have the same spaces', async ({ page }) => {
      await page.goto('/')
      await waitForHydration(page)

      const bubbles = page.locator('.chat-bubble')
      const count = await bubbles.count()

      expect(count).toBeGreaterThan(10)
      await expectEvenSpacing(
        bubbles,
        Array.from({ length: count }, (_, index) => {
          return { name: `home bubble ${index}` }
        }),
      )
    })
  })
}
