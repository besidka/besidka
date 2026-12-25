import type { Page, Route } from '@playwright/test'

export const CALL_ID = 'e2e-voice-call'

export interface VoiceCallRequest {
  route: string
  body: Record<string, any>
}

/**
 * Stands in for the voice provider: a second peer in the same page that
 * answers the offer of the app and sends the provider's events. The audio
 * and the data channel are real, only the voice model is missing.
 */
async function answerOffer(page: Page, offer: string): Promise<string> {
  return await page.evaluate(async (sdp) => {
    const peer = new RTCPeerConnection()
    const audio = new AudioContext()
    const output = audio.createMediaStreamDestination()
    const provider = {
      sent: [] as Record<string, any>[],
      send: (_event: Record<string, unknown>) => {},
      close: () => peer.close(),
    }

    Object.assign(window, { voiceProvider: provider })
    peer.addTrack(output.stream.getAudioTracks()[0]!, output.stream)
    peer.addEventListener('datachannel', ({ channel }) => {
      provider.send = event => channel.send(JSON.stringify(event))
      channel.addEventListener('message', ({ data }) => {
        const event = JSON.parse(data)

        provider.sent.push(event)

        if (event.type === 'session.close') {
          provider.send({
            type: 'session.closed',
            reason: 'close_requested',
            usage: { active_seconds: 12, paused_seconds: 0 },
          })
        }
      })

      const start = () => provider.send({ type: 'session.started' })

      if (channel.readyState === 'open') {
        start()

        return
      }

      channel.addEventListener('open', start)
    })

    await peer.setRemoteDescription({ type: 'offer', sdp })
    await peer.setLocalDescription(await peer.createAnswer())
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1_500)

      peer.addEventListener('icegatheringstatechange', () => {
        if (peer.iceGatheringState === 'complete') {
          clearTimeout(timer)
          resolve()
        }
      })
    })

    return peer.localDescription!.sdp
  }, offer)
}

/** Mocks the call routes. Returns what the app sent to them. */
export async function mockVoiceCallRoutes(
  page: Page,
): Promise<VoiceCallRequest[]> {
  const requests: VoiceCallRequest[] = []

  await page.route('**/api/v1/voice-chat/calls', async (route: Route) => {
    const body = route.request().postDataJSON()

    requests.push({ route: 'start', body })
    await route.fulfill({
      json: {
        call: {
          id: CALL_ID,
          provider: 'openai',
          model: 'gpt-live-1.2',
          modelName: 'GPT-Live 1.2',
          voice: 'gleam',
          voiceName: 'Gleam',
        },
        transport: {
          type: 'webrtc',
          sdp: await answerOffer(page, body.transport.sdp),
        },
        price: {
          unit: 'minute',
          activePerMinute: 0.05,
          standbyPerMinute: 0.02,
          minimumActiveSeconds: 15,
        },
        limits: { maxCallSeconds: 1_800, maxStandbySeconds: 300 },
      },
    })
  })
  await page.route(`**/api/v1/voice-chat/calls/${CALL_ID}/*`, async (route) => {
    const body = route.request().postDataJSON()

    requests.push({ route: route.request().url().split('/').at(-1)!, body })
    await route.fulfill({
      json: body.turns
        ? { saved: body.turns.length }
        : { activeSeconds: 12, standbySeconds: 0, cost: 0.0125 },
    })
  })

  return requests
}

export async function sendVoiceEvent(
  page: Page,
  event: Record<string, unknown>,
): Promise<void> {
  await page.evaluate((payload) => {
    (window as any).voiceProvider.send(payload)
  }, event)
}

/**
 * What the app told the voice to say, in order. Without the words for the time
 * the user waits: they come only when the test runs slowly.
 */
export async function readSpokenTexts(page: Page): Promise<string[]> {
  return await page.evaluate(() => {
    return (window as any).voiceProvider.sent
      .filter((event: { type: string }) => {
        return event.type === 'session.commentary.append'
      })
      .map((event: { content: string }) => event.content)
      .filter((text: string) => !text.startsWith('This is not the answer yet'))
  })
}

/** The user says the words, and the voice hands the question over. */
export async function askByVoice(
  page: Page,
  text: string,
  startMs: number,
): Promise<void> {
  await sendVoiceEvent(page, {
    type: 'session.input_transcript.delta',
    delta: text,
    start_ms: startMs,
    end_ms: startMs + 1_000,
  })
  await sendVoiceEvent(page, {
    type: 'session.delegation.created',
    offset_ms: startMs + 1_200,
    delegation: { id: `question-${startMs}` },
  })
}

/** Small talk that the voice model answers on its own. */
export async function chatByVoice(
  page: Page,
  turn: { user: string, voice: string, startMs: number },
): Promise<void> {
  await sendVoiceEvent(page, {
    type: 'session.input_transcript.delta',
    delta: turn.user,
    start_ms: turn.startMs,
    end_ms: turn.startMs + 400,
  })
  await sendVoiceEvent(page, {
    type: 'session.output_transcript.delta',
    delta: turn.voice,
    start_ms: turn.startMs + 600,
    end_ms: turn.startMs + 1_200,
  })
}
