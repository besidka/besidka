import { expect, test } from '@playwright/test'
import type { FrameLocator, Page } from '@playwright/test'

const FRAME_SELECTOR = '[data-testid="artifact-frame"]'

const LONG_URL = `https://example.com/${'turntable'.repeat(20)}`

const WIDE_TABLE = [
  '## Comparison',
  '',
  '| Model | Price (Poland, December 2026) | Type | Phono stage / BT '
  + '| Cartridge upgrade | Warranty / service |',
  '| --- | --- | --- | --- | --- | --- |',
  '| **Denon DP-300F** | 1129 | automatic | switchable '
  + '| removable headshell with a standard mount '
  + '| 3 years, with a separate registration on the site |',
  `| Other | 999 | manual | none | ${LONG_URL} | 2 years |`,
].join('\n')

const NARROW_TABLE = [
  '| Name | Notes |',
  '| --- | --- |',
  '| Denon | A cell with a longer description of the model |',
].join('\n')

const THREE_COLUMN_TABLE = [
  '| Step | What to do | Why it matters |',
  '| --- | --- | --- |',
  '| One | Clean the stylus with a soft brush | Dust makes the sound dull |',
].join('\n')

const REACT_TABLE = `
export default function Report() {
  return (
    <div id="scroller" className="overflow-x-auto">
      <table className="table">
        <tbody>
          <tr>
            {Array.from({ length: 8 }, (_, index) => (
              <td key={index}><span className="word">Registration</span></td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
}
`

test.use({ viewport: { width: 390, height: 800 } })

async function render(
  page: Page,
  kind: 'markdown' | 'react',
  content: string,
  frameWidth = 358,
): Promise<FrameLocator> {
  await page.goto('/')
  await page.waitForFunction(() => {
    return document.body.dataset.harnessReady === 'true'
  })
  await page.evaluate(() => {
    (window as any).harness.mount({})
  })
  await page.waitForFunction(() => {
    return (window as any).harness.state.ready === true
  })
  await page.locator(FRAME_SELECTOR).evaluate((frame, width) => {
    (frame as HTMLElement).style.width = `${width}px`
  }, frameWidth)
  await page.evaluate((payload) => {
    (window as any).harness.sendResult(payload)
  }, { title: 'Table', kind, content })

  return page.frameLocator(FRAME_SELECTOR)
}

async function overflow(frame: FrameLocator, selector: string) {
  return frame.locator(selector).evaluate((element) => {
    return element.scrollWidth - element.clientWidth
  })
}

test('a wide markdown table scrolls and keeps its words whole', async ({
  page,
}) => {
  const frame = await render(page, 'markdown', WIDE_TABLE)
  const model = frame.getByRole('columnheader', { name: 'Model' })

  await expect(model).toBeVisible()
  expect(await overflow(frame, '.besidka-table')).toBeGreaterThan(100)
  expect(await overflow(frame, 'html')).toBeLessThanOrEqual(0)

  const modelLines = await model.evaluate((cell) => {
    const range = document.createRange()

    range.selectNodeContents(cell)

    return range.getClientRects().length
  })
  const cellWidths = await frame.locator('td').evaluateAll((cells) => {
    return cells.map(cell => cell.getBoundingClientRect().width)
  })

  expect(modelLines).toBe(1)
  expect(Math.max(...cellWidths)).toBeLessThan(260)

  const scrolled = await frame.locator('.besidka-table').evaluate((element) => {
    element.scrollLeft = 80

    return element.scrollLeft
  })

  expect(scrolled).toBe(80)
})

test('a markdown table with two columns fits a phone', async ({ page }) => {
  const frame = await render(page, 'markdown', NARROW_TABLE)

  await expect(frame.getByRole('table')).toBeVisible()
  expect(await overflow(frame, '.besidka-table')).toBeLessThanOrEqual(0)
})

test('a table with three columns fits the desktop panel', async ({ page }) => {
  const frame = await render(page, 'markdown', THREE_COLUMN_TABLE, 421)

  await expect(frame.getByRole('table')).toBeVisible()
  expect(await overflow(frame, '.besidka-table')).toBeLessThanOrEqual(0)
})

test('a react table keeps its words whole', async ({ page }) => {
  const frame = await render(page, 'react', REACT_TABLE)

  await expect(frame.locator('.word').first()).toBeVisible()
  await expect.poll(() => {
    return overflow(frame, '#scroller')
  }).toBeGreaterThan(100)

  const lines = await frame.locator('.word').first().evaluate((word) => {
    return word.getClientRects().length
  })

  expect(lines).toBe(1)
})
