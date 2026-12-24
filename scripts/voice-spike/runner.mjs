/* eslint-disable no-console */

/**
 * BES-701 spike, never merged. Plays scripted phrases into real voice calls
 * and records what comes back. The log is public, so it prints step names
 * only; events and audio go to the preview.
 */

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
} from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { exportPublicKey, openSession } from '../ci/preview-sign-in.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const PRIVATE_KEY_FILE = join(HERE, 'private-key.pem')
const GOOGLE_API = 'https://generativelanguage.googleapis.com/v1beta'
const PREVIEW = /^https:\/\/pr-\d+-besidka\.chernenko\.workers\.dev$/

function sentences(buffer) {
  const parts = buffer.match(/[^.!?…]+[.!?…]+(?=\s|$)/g) ?? []
  const used = parts.join('').length

  return [parts.map(part => part.trim()).filter(Boolean), buffer.slice(used)]
}

export async function runCall({ page, call, api, exchange }) {
  const openai = call.provider === 'openai'
  const history = []
  const heard = { user: '', assistant: '' }
  const pending = new Set()
  const summary = { name: call.name, turns: [], errors: [] }
  let usage = null
  let closed = false
  let ready = false
  let current = null
  let boundary = 0

  const send = event => page.evaluate(e => window.spike.send(e), event)

  async function ask(question, onSentence) {
    const started = Date.now()
    const response = await api('ask', {
      model: call.askModel,
      system: call.askSystem,
      messages: [...history, { role: 'user', content: question }],
    })
    const timing = {}
    let rest = ''
    let full = ''

    for await (const chunk of response.body.pipeThrough(
      new TextDecoderStream(),
    )) {
      timing.firstTokenMs ??= Date.now() - started
      full += chunk
      const [done, left] = sentences(rest + chunk)
      rest = left

      for (const sentence of done) {
        timing.firstSentenceMs ??= Date.now() - started
        await onSentence?.(sentence)
      }
    }

    if (rest.trim()) {
      await onSentence?.(rest.trim())
    }

    timing.totalMs = Date.now() - started
    history.push(
      { role: 'user', content: question },
      { role: 'assistant', content: full },
    )

    return { full, timing }
  }

  async function delegate(id, readQuestion, reply) {
    pending.add(id)
    const turn = current

    try {
      const question = await readQuestion()
      const record = { question, at: Date.now() }
      turn?.delegations.push(record)

      if (!question.trim()) {
        record.empty = true

        return
      }

      await reply(question, record)
    } catch (exception) {
      summary.errors.push(`delegate: ${String(exception).slice(0, 300)}`)
    } finally {
      pending.delete(id)
    }
  }

  async function onServer(event) {
    if (event.type === 'session.started'
      || event.event_type === 'interaction.connected') {
      ready = true
    }

    if (event.type === 'error' || event.event_type === 'error') {
      summary.errors.push(JSON.stringify(event).slice(0, 500))
    }

    if (event.type === 'session.input_transcript.delta') {
      heard.user += event.delta
    }

    if (event.type === 'session.output_transcript.delta') {
      heard.assistant += event.delta
    }

    if (event.type === 'session.usage.updated') {
      usage = event.usage
    }

    if (event.type === 'session.closed') {
      usage = event.usage
      summary.closeReason = event.reason
      closed = true
    }

    if (event.event_type === 'usage_update') {
      summary.googleUsage ??= []
      summary.googleUsage.push(event)
    }

    if (event.event_type === 'interaction.completed') {
      closed = true
    }

    if (event.type === 'session.delegation.created') {
      const id = event.delegation.id

      await delegate(id, async () => {
        // The transcript of the last words can come after the delegation.
        const atEvent = heard.user.slice(boundary)
        await sleep(call.transcriptWaitMs ?? 400)
        const question = heard.user.slice(boundary)

        if (current) {
          current.transcriptAtDelegation = atEvent
        }

        boundary = heard.user.length

        return question
      }, async (question, record) => {
        const { full, timing } = await ask(question, sentence => send({
          type: 'session.commentary.append',
          event_id: `c${Date.now()}`,
          delegation_id: id,
          content: sentence,
        }))
        Object.assign(record, { answer: full, ...timing })
      })
    }

    if (event.event_type === 'function_call') {
      await delegate(
        event.call_id,
        async () => String(event.arguments?.question ?? ''),
        async (question, record) => {
          const { full, timing } = await ask(question)
          Object.assign(record, { answer: full, ...timing })
          await send({
            event_type: 'function_result',
            call_id: event.call_id,
            name: event.name,
            is_error: false,
            result: { answer: full },
          })
        },
      )
    }
  }

  page.spikeHandler = (entry) => {
    if (entry.type === 'dc.open' && !openai) {
      ready = true
    }

    if (entry.type === 'server') {
      void onServer(entry.event)
    }
  }

  const started = Date.now()
  const sdp = await page.evaluate(
    channel => window.spike.offer(channel),
    openai ? 'oai-events' : 'events',
  )
  const answer = await exchange(call, sdp)

  summary.sessionCreateMs = Date.now() - started
  await page.evaluate(value => window.spike.answer(value), answer)

  for (let i = 0; i < 150 && !ready; i++) {
    await sleep(100)
  }

  summary.readyMs = Date.now() - started
  const activeFrom = Date.now()

  if (!ready) {
    summary.errors.push('never ready')
  }

  await sleep(call.leadMs ?? 800)

  // Quiet = the assistant has spoken or had its chance, nothing is pending
  // and it has been silent for a while.
  async function waitQuiet(quietMs, maxMs) {
    const from = Date.now()

    while (Date.now() - from < maxMs) {
      const state = await page.evaluate(() => window.spike.state())
      const silentFor = state.speaking ? 0 : state.now - state.lastLoud

      if (!pending.size && silentFor > quietMs && Date.now() - from > quietMs) {
        return
      }

      await sleep(100)
    }
  }

  for (const step of ready ? call.steps : []) {
    if (Date.now() - activeFrom > (call.maxSeconds ?? 300) * 1000) {
      summary.errors.push('time limit')
      break
    }

    current = {
      clip: step.clip,
      kind: step.kind,
      delegations: [],
      userFrom: heard.user.length,
      assistantFrom: heard.assistant.length,
    }
    summary.turns.push(current)

    // Everything said before this phrase was small talk or already handled.
    boundary = heard.user.length

    if (step.whileSpeakingMs) {
      // Interruption: wait until the assistant has spoken this long.
      const from = Date.now()

      while (Date.now() - from < 20_000) {
        const { speaking } = await page.evaluate(() => window.spike.state())

        if (speaking) {
          await sleep(step.whileSpeakingMs)
          break
        }

        await sleep(50)
      }
    }

    await page.evaluate(name => window.spike.say(name), step.clip)

    if (!step.nextInterrupts) {
      await waitQuiet(step.quietMs ?? 2500, step.maxMs ?? 40_000)
    }
  }

  current = null

  for (const [index, turn] of summary.turns.entries()) {
    const next = summary.turns[index + 1]
    turn.user = heard.user.slice(turn.userFrom, next?.userFrom)
    turn.assistant = heard.assistant.slice(
      turn.assistantFrom,
      next?.assistantFrom,
    )
  }

  if (ready) {
    summary.measuredSecondsAtClose = (Date.now() - activeFrom) / 1000
    await send(openai
      ? { type: 'session.close' }
      : { event_type: 'interaction.complete' })

    for (let i = 0; i < 150 && !closed; i++) {
      await sleep(100)
    }
  }

  summary.closed = closed
  summary.usage = usage
  const recorded = await page.evaluate(() => window.spike.stop())

  return { summary, recorded }
}

export async function openPage(browser) {
  const context = await browser.newContext({ bypassCSP: true })
  const page = await context.newPage()

  await context.route('https://spike.localhost/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>spike</title>',
  }))
  await page.goto('https://spike.localhost/')
  await page.exposeFunction('spikeEvent', (entry) => {
    page.spikeHandler?.(entry)
  })
  await page.evaluate(readFileSync(join(HERE, 'page.js'), 'utf8'))

  return page
}

export const LAUNCH_ARGS = [
  '--autoplay-policy=no-user-gesture-required',
  '--disable-features=WebRtcHideLocalIpsWithMdns',
]

async function exchangeFor(api, call, sdp) {
  if (call.provider === 'openai') {
    const response = await api('calls', {
      provider: 'openai',
      sdp,
      session: call.session,
    })

    return (await response.json()).sdp
  }

  const response = await api('calls', {
    provider: 'google',
    session: call.session,
  })
  const { id, authToken } = await response.json()
  const answer = await fetch(
    `${GOOGLE_API}/interactions/${id}:webrtc?auth_token=${authToken}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offer_sdp: sdp }),
    },
  )

  if (!answer.ok) {
    throw new Error(
      `google webrtc ${answer.status}: ${(await answer.text()).slice(0, 400)}`,
    )
  }

  return (await answer.json()).answer_sdp
}

async function runPlan(browser, plan) {
  if (!PREVIEW.test(plan.origin)) {
    throw new Error('Not a preview origin')
  }

  const base = `${plan.origin}/api/v1/voice-spike`
  const headers = { Authorization: `Bearer ${plan.token}` }
  const api = async (path, body) => {
    const response = await fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      throw new Error(
        `${path} ${response.status}: ${(await response.text()).slice(0, 700)}`,
      )
    }

    return response
  }

  for (const call of plan.calls) {
    const page = await openPage(browser)
    let result

    try {
      await page.evaluate(clips => window.spike.start(clips), plan.clips)
      result = await runCall({
        page,
        call,
        api,
        exchange: (value, sdp) => exchangeFor(api, value, sdp),
      })
    } catch (exception) {
      result = {
        summary: { name: call.name, errors: [String(exception)] },
        recorded: await page.evaluate(() => window.spike.stop())
          .catch(() => ({ events: [], levels: {}, audio: '' })),
      }
    }

    await page.context().close()
    const { audio, ...rest } = result.recorded
    const files = {
      [`${call.name}.json`]: JSON.stringify({ ...result.summary, ...rest }),
      [`${call.name}.webm`]: Buffer.from(audio, 'base64'),
    }

    for (const [name, body] of Object.entries(files)) {
      const response = await fetch(`${base}/results/${name}`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/octet-stream' },
        body,
      })

      console.log(name, response.status)
    }
  }
}

async function findPullRequest() {
  const url = 'https://api.github.com/repos/besidka/besidka/pulls'
    + `?state=open&head=besidka:${process.env.GITHUB_REF_NAME}`

  for (let i = 0; i < 40; i++) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
    })
    const [pull] = response.ok ? await response.json() : []

    if (pull) {
      return pull.number
    }

    await sleep(15_000)
  }

  throw new Error('No open pull request for this branch')
}

async function main() {
  const [command] = process.argv.slice(2)

  if (command === 'key') {
    const { publicKey, privateKey } = generateKeyPairSync('x25519')

    writeFileSync(join(HERE, 'public-key.txt'), exportPublicKey(publicKey))
    writeFileSync(
      PRIVATE_KEY_FILE,
      privateKey.export({ format: 'pem', type: 'pkcs8' }),
      { mode: 0o600 },
    )

    return
  }

  const { chromium } = createRequire(process.env.SPIKE_DRIVER)(
    'playwright-core',
  )
  const privateKey = createPrivateKey(readFileSync(PRIVATE_KEY_FILE))
  const keyPair = { privateKey, publicKey: createPublicKey(privateKey) }
  const runId = process.env.SPIKE_RUN_ID
  const idleMs = Number(process.env.SPIKE_IDLE_MINUTES ?? 20) * 60_000
  const number = await findPullRequest()
  const origin = `https://pr-${number}-besidka.chernenko.workers.dev`
  const browser = await chromium.launch({ channel: 'chrome', args: LAUNCH_ARGS })
  let step = 0
  let idleFrom = Date.now()

  while (Date.now() - idleFrom < idleMs) {
    const response = await fetch(
      `${origin}/api/v1/voice-spike/grants/${runId}?step=${step}`,
    ).catch(() => null)
    const sealed = response?.ok ? (await response.json()).sealed : null

    if (!sealed) {
      await sleep(15_000)
      continue
    }

    const plan = openSession(sealed, keyPair)

    if (plan.stop) {
      break
    }

    console.log(`Plan ${step}: ${plan.calls.length} calls`)
    await runPlan(browser, plan).catch((exception) => {
      console.log(`Plan ${step} failed: ${exception.message.slice(0, 200)}`)
    })
    step++
    idleFrom = Date.now()
  }

  await browser.close()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main()
}
