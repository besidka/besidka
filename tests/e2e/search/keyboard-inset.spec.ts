import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const PHONE_VIEWPORT = { width: 390, height: 844 }
const DESKTOP_VIEWPORT = { width: 1280, height: 800 }
const KEYBOARD_HEIGHT = 300
const GEOMETRY_TOLERANCE = 2
const CHAT_TEXTAREA = 'textarea[placeholder="Type your message here..."]'

interface FakeVisualViewportWindow {
  __setKeyboardHeight: (height: number) => void
  __setWindowScroll: (height: number) => void
}

interface BoxMetrics {
  bottom: number
  left: number
  right: number
  topLeftRadius: string
  topRightRadius: string
  bottomLeftRadius: string
  bottomRightRadius: string
}

test.describe.configure({ timeout: 45_000 })

async function installFakeVisualViewport(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const events = new EventTarget()
    const fullHeight = window.innerHeight
    let keyboardHeight = 0
    let windowScroll = 0

    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      get: () => fullHeight - windowScroll,
    })
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => windowScroll,
    })

    const fakeViewport = {
      get height() {
        return window.innerHeight - keyboardHeight
      },
      get width() {
        return window.innerWidth
      },
      get offsetTop() {
        return windowScroll
      },
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
    }

    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      get: () => fakeViewport,
    })

    const fakeWindow = window as unknown as FakeVisualViewportWindow

    fakeWindow.__setKeyboardHeight = (height: number) => {
      keyboardHeight = height
      events.dispatchEvent(new Event('resize'))
    }

    fakeWindow.__setWindowScroll = (height: number) => {
      windowScroll = height
      events.dispatchEvent(new Event('resize'))
    }
  })
}

/**
 * The second way iOS makes room for the keyboard: it scrolls the window and
 * shrinks the layout viewport. Only the reported values are faked, so the part
 * of the page above `height` counts as hidden above the screen.
 */
async function setWindowScroll(page: Page, height: number): Promise<void> {
  await page.evaluate((windowScroll) => {
    const fakeWindow = window as unknown as FakeVisualViewportWindow

    fakeWindow.__setWindowScroll(windowScroll)
  }, height)
}

async function getLastTurn(page: Page): Promise<{
  top: number
  bottom: number
}> {
  return page.evaluate(() => {
    const user = [...document.querySelectorAll('[data-role="user"]')].at(-1)
    const reply = [
      ...document.querySelectorAll('[data-role="assistant"]'),
    ].at(-1)

    return {
      top: user?.getBoundingClientRect().top ?? Number.NaN,
      bottom: reply?.getBoundingClientRect().bottom ?? Number.NaN,
    }
  })
}

async function setKeyboardHeight(page: Page, height: number): Promise<void> {
  await page.evaluate((keyboardHeight) => {
    const fakeWindow = window as unknown as FakeVisualViewportWindow

    fakeWindow.__setKeyboardHeight(keyboardHeight)
  }, height)
}

async function openSearchModal(page: Page): Promise<Locator> {
  await page.goto('/chats/new')
  await waitForHydration(page)

  const modal = page.getByTestId('search-modal')

  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+k')
    await expect(modal).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })

  return modal
}

async function focusSearchInput(modal: Locator): Promise<void> {
  const input = modal.locator('input').first()

  await input.focus()
  await expect(input).toBeFocused()
}

async function getBoxMetrics(modal: Locator): Promise<BoxMetrics> {
  return modal.locator('.modal-box').first().evaluate((box) => {
    const rect = box.getBoundingClientRect()
    const style = getComputedStyle(box)

    return {
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      topLeftRadius: style.borderTopLeftRadius,
      topRightRadius: style.borderTopRightRadius,
      bottomLeftRadius: style.borderBottomLeftRadius,
      bottomRightRadius: style.borderBottomRightRadius,
    }
  })
}

async function expectKeyboardOpen(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute(
    'data-keyboard-open',
    '',
  )
}

async function expectKeyboardClosed(page: Page): Promise<void> {
  await expect(page.locator('html')).not.toHaveAttribute(
    'data-keyboard-open',
    /.*/,
  )
}

async function expectBoxBottomNear(
  modal: Locator,
  expectedBottom: number,
): Promise<void> {
  await expect.poll(async () => {
    const metrics = await getBoxMetrics(modal)

    return Math.abs(metrics.bottom - expectedBottom)
  }, { timeout: 5_000 }).toBeLessThanOrEqual(GEOMETRY_TOLERANCE)
}

async function getComposerBottom(page: Page): Promise<number> {
  return page.locator(CHAT_TEXTAREA).evaluate((textarea) => {
    const composer = textarea.closest('.fixed') as HTMLElement

    return composer.getBoundingClientRect().bottom
  })
}

test.describe('search modal above the keyboard on a phone', () => {
  test.use({ viewport: PHONE_VIEWPORT })

  test.beforeEach(async ({ page }) => {
    await installFakeVisualViewport(page)
  })

  test('floats above the keyboard with rounded corners, then docks', async ({
    page,
  }) => {
    const modal = await openSearchModal(page)

    await focusSearchInput(modal)
    await setKeyboardHeight(page, KEYBOARD_HEIGHT)

    await expectKeyboardOpen(page)
    await expectBoxBottomNear(modal, PHONE_VIEWPORT.height - KEYBOARD_HEIGHT)

    const openMetrics = await getBoxMetrics(modal)

    expect(openMetrics.bottomLeftRadius).not.toBe('0px')
    expect(openMetrics.bottomRightRadius).not.toBe('0px')
    expect(openMetrics.bottomLeftRadius).toBe(openMetrics.topLeftRadius)
    expect(openMetrics.bottomRightRadius).toBe(openMetrics.topRightRadius)

    await setKeyboardHeight(page, 0)

    await expectKeyboardClosed(page)
    await expectBoxBottomNear(modal, PHONE_VIEWPORT.height)

    const closedMetrics = await getBoxMetrics(modal)

    expect(closedMetrics.bottomLeftRadius).toBe('0px')
    expect(closedMetrics.bottomRightRadius).toBe('0px')
    expect(closedMetrics.topLeftRadius).not.toBe('0px')
    expect(closedMetrics.topRightRadius).not.toBe('0px')
  })

  test('ignores a viewport resize while no text field has focus', async ({
    page,
  }) => {
    const modal = await openSearchModal(page)

    await focusSearchInput(modal)
    await setKeyboardHeight(page, KEYBOARD_HEIGHT)
    await expectKeyboardOpen(page)

    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur()
    })
    await setKeyboardHeight(page, KEYBOARD_HEIGHT)

    await expectKeyboardClosed(page)
    await expectBoxBottomNear(modal, PHONE_VIEWPORT.height)
  })

  test('lifts the chat composer above the keyboard', async ({ page }) => {
    await page.goto('/chats/new')
    await waitForHydration(page)

    const textarea = page.locator(CHAT_TEXTAREA)

    await expect(textarea).toBeVisible()
    await textarea.focus()
    await expect(textarea).toBeFocused()

    const restingBottom = await getComposerBottom(page)

    await setKeyboardHeight(page, KEYBOARD_HEIGHT)

    await expectKeyboardOpen(page)
    await expect.poll(() => getComposerBottom(page), { timeout: 5_000 })
      .toBeLessThanOrEqual(
        PHONE_VIEWPORT.height - KEYBOARD_HEIGHT + GEOMETRY_TOLERANCE,
      )

    await setKeyboardHeight(page, 0)

    await expectKeyboardClosed(page)
    await expect.poll(() => getComposerBottom(page), { timeout: 5_000 })
      .toBeGreaterThan(PHONE_VIEWPORT.height - KEYBOARD_HEIGHT + 50)
    expect(restingBottom).toBeGreaterThan(
      PHONE_VIEWPORT.height - KEYBOARD_HEIGHT + 50,
    )
  })
})

test.describe('last turn of a chat above the keyboard on a phone', () => {
  test.use({ viewport: PHONE_VIEWPORT })

  test.beforeEach(async ({ page }) => {
    await installFakeVisualViewport(page)
    await page.goto('/chats/test?scenario=short&messages=2')
    await waitForHydration(page)
    await expect(page.locator('[data-role="assistant"]')).toBeVisible()
    await expect.poll(async () => (await getLastTurn(page)).top, {
      timeout: 10_000,
    }).toBeLessThan(120)
    await page.locator(CHAT_TEXTAREA).focus()
  })

  test('stays in place when the keyboard covers the page', async ({
    page,
  }) => {
    const before = await getLastTurn(page)

    await setKeyboardHeight(page, KEYBOARD_HEIGHT)
    await expectKeyboardOpen(page)
    await expect.poll(() => getComposerBottom(page), { timeout: 5_000 })
      .toBeLessThanOrEqual(
        PHONE_VIEWPORT.height - KEYBOARD_HEIGHT + GEOMETRY_TOLERANCE,
      )

    const opened = await getLastTurn(page)

    expect(Math.abs(opened.top - before.top))
      .toBeLessThanOrEqual(GEOMETRY_TOLERANCE)

    await setKeyboardHeight(page, 0)
    await expectKeyboardClosed(page)

    const closed = await getLastTurn(page)

    expect(Math.abs(closed.top - before.top))
      .toBeLessThanOrEqual(GEOMETRY_TOLERANCE)
  })

  test('stays on the screen when iOS scrolls the window', async ({
    page,
  }) => {
    const before = await getLastTurn(page)

    await setWindowScroll(page, KEYBOARD_HEIGHT)
    await expect.poll(async () => {
      const { top } = await getLastTurn(page)

      return Math.abs(top - KEYBOARD_HEIGHT - before.top)
    }, { timeout: 5_000 }).toBeLessThanOrEqual(GEOMETRY_TOLERANCE)

    await setWindowScroll(page, 0)
    await expect.poll(async () => {
      const { top } = await getLastTurn(page)

      return Math.abs(top - before.top)
    }, { timeout: 5_000 }).toBeLessThanOrEqual(GEOMETRY_TOLERANCE)
  })
})

test.describe('search modal on desktop', () => {
  test.use({ viewport: DESKTOP_VIEWPORT })

  test('stays centered with rounded corners and no keyboard padding', async ({
    page,
  }) => {
    const modal = await openSearchModal(page)

    await expectKeyboardClosed(page)

    const metrics = await getBoxMetrics(modal)
    const leftMargin = metrics.left
    const rightMargin = DESKTOP_VIEWPORT.width - metrics.right

    expect(Math.abs(leftMargin - rightMargin))
      .toBeLessThanOrEqual(GEOMETRY_TOLERANCE)
    expect(metrics.topLeftRadius).not.toBe('0px')
    expect(metrics.topRightRadius).not.toBe('0px')
    expect(metrics.bottomLeftRadius).not.toBe('0px')
    expect(metrics.bottomRightRadius).not.toBe('0px')

    const modalPaddingBottom = await modal.evaluate((element) => {
      return getComputedStyle(element).paddingBottom
    })

    expect(modalPaddingBottom).toBe('0px')
  })
})
