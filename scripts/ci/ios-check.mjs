/**
 * Runs the steps of an iOS check in the iPhone Simulator of a macOS runner
 * (BES-663). Started by the "iOS check" workflow, see `scripts/ios-check.mjs`
 * for the caller's side and the steps format.
 */

/* eslint-disable no-console */

import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const APPIUM_PORT = 4723
const DEVICE_NAME = 'iPhone 17'
const APP_NAME = 'Besidka'
const WAIT_TIMEOUT_MS = 3 * 60_000
const REPEAT_TAP_AFTER_MS = 10_000
const NATIVE_CONTEXT = 'NATIVE_APP'
const SAFARI = 'com.apple.mobilesafari'
const SHARE_SHEET = '~ShareSheet.RemoteContainerView'

export function resolveOrigin(target) {
  if (target === 'production') {
    return 'https://besidka.com'
  }

  if (target === 'preview') {
    return 'https://preview-besidka.chernenko.workers.dev'
  }

  if (/^[1-9]\d*$/.test(target ?? '')) {
    return `https://pr-${target}-besidka.chernenko.workers.dev`
  }

  throw new Error('The target is a pull request number, preview or production')
}

export function pickDevice(devices, name = DEVICE_NAME) {
  const [match] = Object.entries(devices)
    .map(([runtime, list]) => {
      const version = runtime.match(/\.iOS-([\d-]+)$/)?.[1]
        .split('-').map(Number)

      return { version, device: list.find(item => item.name === name) }
    })
    .filter(({ version, device }) => version && device)
    .sort((first, second) => {
      return second.version[0] - first.version[0]
        || (second.version[1] ?? 0) - (first.version[1] ?? 0)
    })

  if (!match) {
    throw new Error(`No simulator called ${name}`)
  }

  return { udid: match.device.udid, version: match.version.join('.') }
}

export function screenshotName(index, name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-')

  return `${String(index).padStart(2, '0')}-${slug}.png`
}

function simctl(...args) {
  return execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' })
}

async function waitFor(check, message, timeout = WAIT_TIMEOUT_MS) {
  const deadline = Date.now() + timeout

  while (Date.now() < deadline) {
    const result = await check()

    if (result) {
      return result
    }

    await sleep(500)
  }

  throw new Error(message)
}

async function startAppium(directory) {
  const server = spawn('npx', [
    'appium', '--address', '127.0.0.1', '--port', String(APPIUM_PORT),
    '--log-level', 'info', '--log', join(directory, 'appium.log'),
  ], { stdio: 'ignore' })

  await waitFor(async () => {
    try {
      return (await fetch(`http://127.0.0.1:${APPIUM_PORT}/status`)).ok
    } catch {
      return false
    }
  }, 'Appium did not start', 60_000)

  return server
}

async function connect(device, agentPath) {
  const { remote } = await import('webdriverio')
  const driver = await remote({
    hostname: '127.0.0.1',
    port: APPIUM_PORT,
    logLevel: 'warn',
    connectionRetryTimeout: 15 * 60_000,
    connectionRetryCount: 3,
    capabilities: {
      'platformName': 'iOS',
      'browserName': 'Safari',
      'appium:automationName': 'XCUITest',
      'appium:udid': device.udid,
      'appium:platformVersion': device.version,
      'appium:usePreinstalledWDA': true,
      'appium:prebuiltWDAPath': agentPath,
      'appium:simulatorStartupTimeout': 10 * 60_000,
      'appium:wdaLaunchTimeout': 5 * 60_000,
      'appium:newCommandTimeout': 10 * 60,
      'appium:connectHardwareKeyboard': false,
      'appium:nativeWebTap': true,
      'appium:webviewConnectTimeout': 90_000,
      'appium:additionalWebviewBundleIds': ['*'],
    },
  })

  await driver.updateSettings({
    animationCoolOffTimeout: 0,
    waitForIdleTimeout: 0,
  })

  return driver
}

export function centerOnScreen(box, container = { x: 0, y: 0 }) {
  return {
    x: Math.round(container.x + box.x + box.width / 2),
    y: Math.round(container.y + box.y + box.height / 2),
  }
}

/**
 * Finds a native control by its label and returns its center. The rows of the
 * share sheet live in a remote view and report coordinates relative to it, so
 * a plain element click misses them.
 */
async function locateNative(driver, label) {
  const types = ['Button', 'Cell', 'Icon']
    .map(type => `"XCUIElementType${type}"`)
    .join(', ')
  const selector = '-ios predicate string:'
    + `type IN {${types}} AND label == "${label}"`
  const [sheet] = await driver.$$(SHARE_SHEET).getElements()
  const [row] = sheet ? await sheet.$$(selector).getElements() : []

  if (row) {
    return centerOnScreen(
      await driver.getElementRect(row.elementId),
      await driver.getElementRect(sheet.elementId),
    )
  }

  for (const control of await driver.$$(selector).getElements()) {
    const box = await driver.getElementRect(control.elementId)

    if (box.width) {
      return centerOnScreen(box)
    }
  }

  return null
}

async function findNative(driver, label) {
  try {
    return await locateNative(driver, label)
  } catch (exception) {
    if (exception.name === 'stale element reference') {
      return null
    }

    throw exception
  }
}

/**
 * Runs in the page. Safari shows a tip that swallows or cancels the first tap,
 * so `tap` repeats a tap that did not end in a click. A tap that opened another
 * page leaves the mark undefined.
 */
function watchForClick() {
  window.iosCheckClicked = false
  window.addEventListener('click', () => {
    window.iosCheckClicked = true
  }, { capture: true, once: true })
}

/** Runs in the page. */
function bringIntoView(element) {
  const { top, bottom } = element.getBoundingClientRect()

  if (top < 0 || bottom > window.innerHeight) {
    element.scrollIntoView({ block: 'center' })
  }
}

/** Runs in the page. A tap does nothing before Vue takes the page over. */
function isHydrated() {
  const root = document.querySelector('#__nuxt')

  return !root || root.__vue_app__?.$nuxt?.isHydrating === false
}

/**
 * The helpers a steps file gets. Screenshots are named after the mode:
 * `safari` until `installApp` opens the home-screen app, then `app`.
 */
export function createHelpers({ driver, device, origin, directory }) {
  let mode = 'safari'
  let screenshots = 0

  async function native(callback) {
    const context = await driver.getContext()

    await driver.switchContext(NATIVE_CONTEXT)

    try {
      return await callback(driver)
    } finally {
      await driver.switchContext(context)
    }
  }

  async function tapNative(label, { opens, scroll = false } = {}) {
    await tapOnce(label, scroll)

    if (!opens) {
      return
    }

    let tappedAt = Date.now()

    await waitFor(async () => {
      if (await findNative(driver, opens)) {
        return true
      }

      if (Date.now() - tappedAt < REPEAT_TAP_AFTER_MS) {
        return false
      }

      const center = await findNative(driver, label)
      const isOpen = Boolean(await findNative(driver, opens))

      if (center && !isOpen) {
        await touch(label, center)
        tappedAt = Date.now()
      }

      return isOpen
    }, `${label} did not open ${opens}`)
  }

  async function tapOnce(label, scroll) {
    const { width, height } = await driver.getWindowSize()
    let previous
    const center = await waitFor(async () => {
      const position = await findNative(driver, label)

      if (position && position.y < height - 30) {
        const isStill = position.x === previous?.x
          && position.y === previous?.y

        previous = position

        return isStill && position
      }

      if (scroll) {
        await driver.execute('mobile: dragFromToForDuration', {
          duration: 0.1,
          fromX: width / 2,
          fromY: height * 0.8,
          toX: width / 2,
          toY: height * 0.4,
        })
      }
    }, `No native control called ${label}`)

    await touch(label, center)
  }

  async function touch(label, center) {
    console.log(`Tap ${label} at ${center.x}, ${center.y}`)
    await driver.execute('mobile: tap', center)
    await sleep(2_000)
  }

  function screenshot(name) {
    screenshots += 1

    const file = screenshotName(screenshots, `${mode} ${name}`)

    simctl('io', device.udid, 'screenshot', join(directory, file))
    console.log(`Screenshot: ${file}`)
  }

  async function settle() {
    await waitFor(() => driver.execute(isHydrated), 'The page did not start')
    await sleep(3_000)
  }

  async function open(path) {
    await driver.url(new URL(path, origin).href)
    await settle()
  }

  async function switchToApp() {
    const { id } = await waitFor(async () => {
      const contexts = await driver.execute('mobile: getContexts', {
        waitForWebviewMs: 5_000,
      })

      console.log(`Pages: ${JSON.stringify(contexts)}`)

      return contexts.find(({ bundleId, url }) => {
        return bundleId !== SAFARI && url?.startsWith(origin)
      })
    }, 'The home-screen app has no page')

    await driver.switchContext(id)
  }

  async function installApp(path) {
    if (mode === 'app') {
      throw new Error('The home-screen app is already open')
    }

    await open(path)
    await driver.switchContext(NATIVE_CONTEXT)
    await tapNative('More', { opens: 'Share' })
    await tapNative('Share', { opens: 'View More' })
    await tapNative('View More', { opens: 'Add to Home Screen' })
    await tapNative('Add to Home Screen', { opens: 'Add', scroll: true })
    await sleep(5_000)
    screenshot('add to home screen')
    await tapNative('Add')
    await waitFor(async () => {
      const add = await findNative(driver, 'Add')

      return !add || touch('Add', add)
    }, 'The Add to Home Screen sheet did not close')
    await sleep(2_000)
    await driver.execute('mobile: terminateApp', { bundleId: SAFARI })
    await tapNative(APP_NAME)
    mode = 'app'
    await switchToApp()
    await settle()
  }

  async function waitUntilStill(element) {
    let previous

    await waitFor(async () => {
      const box = JSON.stringify(
        await driver.getElementRect(element.elementId),
      )
      const isStill = box === previous

      previous = box

      return isStill
    }, 'The element keeps moving')
  }

  async function tap(selector) {
    await driver.$(selector).waitForExist({ timeout: 60_000 })

    const element = await driver.$(selector)

    await driver.execute(bringIntoView, element)
    await waitUntilStill(element)
    await waitFor(async () => {
      await driver.execute(watchForClick)
      await element.click()
      await sleep(1_500)

      return await driver.execute(() => window.iosCheckClicked !== false)
    }, `No click on ${selector}. Is it behind the keyboard?`)
  }

  async function type(text) {
    await native(async () => {
      const [field] = Object.values(await driver.getActiveElement())

      await driver.elementSendKeys(field, text)
    })
  }

  async function saveFailure() {
    screenshot('failed')
    await driver.switchContext(NATIVE_CONTEXT)
    writeFileSync(
      join(directory, 'failed-native.xml'),
      await driver.getPageSource(),
    )
  }

  return {
    driver,
    installApp,
    native,
    open,
    run: (callback, ...args) => driver.execute(callback, ...args),
    saveFailure,
    screenshot,
    tap,
    tapNative,
    type,
    wait: sleep,
  }
}

function findDevice() {
  const { devices } = JSON.parse(
    simctl('list', 'devices', 'available', '--json'),
  )

  return pickDevice(devices)
}

async function main() {
  const device = findDevice()

  if (process.argv[2] === 'boot') {
    simctl('boot', device.udid)

    return
  }

  const { target, steps } = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'),
  ).inputs
  const directory = process.env.OUTPUT_DIRECTORY
  const stepsFile = join(process.env.RUNNER_TEMP, 'steps.mjs')

  mkdirSync(directory, { recursive: true })
  writeFileSync(stepsFile, steps)

  const { default: check } = await import(pathToFileURL(stepsFile))

  console.log(`${DEVICE_NAME}, iOS ${device.version}`)
  simctl('bootstatus', device.udid, '-b')
  console.log('Simulator is ready')

  const server = await startAppium(directory)

  try {
    const driver = await connect(device, process.env.WDA_PATH)

    console.log('Safari is ready')

    const helpers = createHelpers({
      driver, device, origin: resolveOrigin(target), directory,
    })

    try {
      await check(helpers)
    } catch (exception) {
      console.error(exception)
      await helpers.saveFailure()
      process.exitCode = 1
    }
  } finally {
    server.kill()
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main()
    process.exit()
  } catch (exception) {
    console.error(exception)
    process.exit(1)
  }
}
