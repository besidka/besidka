/* eslint-disable no-console, @stylistic/max-len */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const { chromium } = createRequire(process.env.DRIVER)('playwright-core')
const plan = JSON.parse(readFileSync('scripts/voice-live/plan.json', 'utf8'))
const host = `pr-${plan.pullRequest}-besidka.chernenko.workers.dev`
const OUT = 'voice-live-out'

mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const context = await browser.newContext({
  bypassCSP: true,
  storageState: join(homedir(), '.cache', 'besidka-preview', `${host}.json`),
})
const page = await context.newPage()

await page.goto(`https://${host}/privacy-policy`)
await page.addScriptTag({ content: readFileSync('scripts/voice-live/page.js', 'utf8') })

const report = []
let failures = 0

for (const job of plan.voices ?? []) {
  const result = await page.evaluate(input => window.recordVoice(input), job)

  for (const { audio, ...clip } of result.clips) {
    writeFileSync(join(OUT, `${clip.name}.webm`), Buffer.from(audio, 'base64'))
  }

  for (const clip of result.clips) {
    delete clip.audio
  }

  report.push(result)
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  console.log(result.voice, result.clips.length, result.activeSeconds, result.errors.join(' '))

  failures = result.errors.length && !result.clips.length ? failures + 1 : 0

  if (failures === 3) {
    console.log('Three failed calls in a row, stopping')
    break
  }
}

const calls = []

/** The voice said something after the last phrase and is quiet again. */
async function waitForReply(callPage, { quietMs = 1_800, maxMs = 45_000 } = {}) {
  const from = Date.now()

  while (Date.now() - from < maxMs) {
    const isDone = await callPage.evaluate((quiet) => {
      const { log, isVoice, lastVoiceAt } = window.__voice
      const saidAt = log.findLast(entry => entry.type === 'said')?.at ?? 0

      return !isVoice()
        && lastVoiceAt() > saidAt + 300
        && performance.now() - lastVoiceAt() > quiet
    }, quietMs)

    if (isDone) {
      return
    }

    await callPage.waitForTimeout(100)
  }
}

for (const call of plan.calls ?? []) {
  const callPage = await context.newPage()
  const entry = { name: call.name, errors: [], log: [] }
  let slug = null

  const network = []
  const isLogged = url => /\/api\/v1\/(?:chats|voice-chat)/.test(url)

  callPage.on('request', request => isLogged(request.url()) && network.push({
    at: Date.now(), kind: 'request', method: request.method(), path: new URL(request.url()).pathname,
  }))
  callPage.on('response', response => isLogged(response.url()) && network.push({
    at: Date.now(), kind: 'response', status: response.status(), path: new URL(response.url()).pathname,
  }))
  entry.network = network
  await callPage.addInitScript({ path: 'scripts/voice-live/call-hooks.js' })
  await callPage.route(/\/api\/v1\/chats\/[^/?]+$/, async (route) => {
    const request = route.request()

    if (request.method() !== 'POST') {
      return route.fallback()
    }

    const body = request.postDataJSON()

    entry.sends = [...(entry.sends ?? []), {
      hasVoiceCallId: Boolean(body.voiceCallId),
    }]

    return route.fallback({
      postData: JSON.stringify({ ...body, model: call.model, reasoning: 'off' }),
    })
  })

  try {
    await callPage.goto(`https://${host}/chats/new`)
    await callPage.getByRole('button', { name: 'Reject all' })
      .click({ timeout: 12_000 }).catch(() => {})

    for (const name of new Set(call.steps.flatMap(step => step.say ?? []))) {
      await callPage.evaluate(([clip, data]) => window.__voice.load(clip, data), [
        name,
        readFileSync(`scripts/voice-live/clips/${name}.webm`, 'base64'),
      ])
    }

    await callPage.getByTestId('voice-call-start-button').click({ timeout: 15_000 })
    const accept = callPage.getByTestId('voice-call-notice-start')

    if (await accept.isVisible({ timeout: 2_000 }).catch(() => false)
      || await accept.waitFor({ timeout: 2_000 }).then(() => true, () => false)) {
      await accept.click()
    }

    await callPage.waitForFunction(() => {
      return window.__voice.log.some(({ type }) => type === 'session.started')
    }, null, { timeout: 30_000 })
    await callPage.waitForTimeout(1_500)

    for (const step of call.steps) {
      if (step.say) {
        await callPage.evaluate(name => window.__voice.say(name), step.say)
      }

      if (step.waitMs) {
        await callPage.waitForTimeout(step.waitMs)
      }

      if (step.untilVoiceMs) {
        await callPage.waitForFunction(() => {
          const { log } = window.__voice
          const saidAt = log.findLast(({ type }) => type === 'said').at
          const question = log.findLast(({ type }) => type === '> session.commentary.append')

          return question && question.at > saidAt
        }, null, { timeout: 30_000 })
        await callPage.waitForTimeout(step.untilVoiceMs)
      }

      if (step.answer) {
        await callPage.waitForFunction(() => {
          const { log } = window.__voice
          const saidAt = log.findLast(({ type }) => type === 'said').at

          return log.some(({ type, at }) => {
            return at > saidAt && /^> session\.(?:commentary|thinking)/.test(type)
          })
        }, null, { timeout: 40_000 })
        await callPage.waitForTimeout(1_500)
        await waitForReply(callPage)
      }

      if (step.reply) {
        await waitForReply(callPage)
      }
    }

    slug = new URL(callPage.url()).pathname.match(/^\/chats\/([^/]+)$/)?.[1] ?? null
    await callPage.getByTestId('voice-call-end').click({ timeout: 5_000 })
    await callPage.waitForTimeout(3_000)
  } catch (exception) {
    entry.errors.push(String(exception).slice(0, 2_500))
    slug ??= new URL(callPage.url()).pathname.match(/^\/chats\/([^/]+)$/)?.[1] ?? null
  }

  entry.timeOrigin = await callPage.evaluate(() => performance.timeOrigin).catch(() => 0)
  entry.log = await callPage.evaluate(() => window.__voice?.log ?? []).catch(() => [])

  if (slug && slug !== 'new') {
    const chat = await context.request.get(`https://${host}/api/v1/chats/${slug}`)
    const data = await chat.json().catch(() => ({}))

    entry.messages = (data.messages ?? []).map(message => ({
      role: message.role,
      isVoice: Boolean(message.voiceCallId),
      text: message.parts?.filter(part => part.type === 'text')
        .map(part => part.text).join('').slice(0, 400),
    }))
    entry.voiceChatCost = data.voiceChatCost
    const removed = await context.request.delete(`https://${host}/api/v1/chats/${slug}`, {
      headers: { origin: `https://${host}` },
    })

    entry.deleted = removed.status()
  }

  await callPage.close()
  calls.push(entry)
  writeFileSync(join(OUT, 'calls.json'), JSON.stringify(calls, null, 1))
  console.log(call.name, entry.log.length, entry.errors.join(' '))
}

await browser.close()
