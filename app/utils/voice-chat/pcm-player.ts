import { PCM_SAMPLE_RATE } from '~/utils/voice-chat/pcm'
import type { VoiceTextKind } from '~/utils/voice-chat/transport'

const TICK_MS = 100

/** Hides small gaps between the messages of the provider. */
const START_DELAY_SECONDS = 0.1

/** Browsers slow down the timers of a page in the background. */
const SCHEDULE_AHEAD_SECONDS = 1.5

interface PlayerItem {
  samples: Float32Array<ArrayBuffer>
  text: string
  kind: VoiceTextKind
}

interface ScheduledItem extends PlayerItem {
  node: AudioBufferSourceNode | null
  startAt: number
  endAt: number
  isStarted: boolean
}

export interface PcmPlayerOptions {
  context: AudioContext
  /** An element that a tap of the user has already unlocked. */
  speaker: HTMLAudioElement
  /** The words of a piece of sound, when that piece starts to play. */
  onText: (text: string, kind: VoiceTextKind) => void
  /** Runs all the time, also when nothing plays. */
  onTick: () => void
  onBlocked: () => void
}

/**
 * Plays the sound that a voice provider sends over a socket. It can come
 * much faster than it plays, so the player can pause it, go on from the same
 * moment and throw away what was not heard.
 *
 * The silent source runs all the time. Without any source WebKit makes no
 * more samples for the stream, and an iPhone then repeats the last ones as a
 * loud buzz until the voice speaks again (BES-723). It can go when no
 * supported iOS has https://bugs.webkit.org/show_bug.cgi?id=275656 anymore.
 */
export function createPcmPlayer(options: PcmPlayerOptions) {
  const { context, speaker } = options
  const output = context.createMediaStreamDestination()
  const silence = context.createConstantSource()
  let queue: PlayerItem[] = []
  let scheduled: ScheduledItem[] = []
  let endsAt = 0
  let isPaused = false

  silence.offset.value = 0
  silence.connect(output)
  silence.start()
  speaker.srcObject = output.stream
  speaker.play().catch(options.onBlocked)

  function createNode(
    samples: Float32Array<ArrayBuffer>,
    startAt: number,
  ): AudioBufferSourceNode | null {
    if (!samples.length) {
      return null
    }

    const buffer = context.createBuffer(1, samples.length, PCM_SAMPLE_RATE)
    const node = context.createBufferSource()

    buffer.copyToChannel(samples, 0)
    node.buffer = buffer
    node.connect(output)
    node.start(startAt)

    return node
  }

  function schedule(): void {
    const now = context.currentTime

    while (!isPaused && queue.length && endsAt < now + SCHEDULE_AHEAD_SECONDS) {
      const item = queue.shift()!
      const startAt = endsAt > now ? endsAt : now + START_DELAY_SECONDS

      endsAt = startAt + item.samples.length / PCM_SAMPLE_RATE
      scheduled.push({
        ...item,
        node: createNode(item.samples, startAt),
        startAt,
        endAt: endsAt,
        isStarted: false,
      })
    }
  }

  function reportStarted(): void {
    const now = context.currentTime

    for (const item of scheduled) {
      if (item.isStarted || item.startAt > now) {
        continue
      }

      item.isStarted = true

      if (item.text) {
        options.onText(item.text, item.kind)
      }
    }

    scheduled = scheduled.filter(item => item.endAt > now)
  }

  function tick(): void {
    reportStarted()
    schedule()
    options.onTick()
  }

  /** Stops the sound and returns what was not heard yet. */
  function takeBack(): PlayerItem[] {
    const now = context.currentTime
    const unheard = scheduled.map((item) => {
      const heard = Math.max(0, now - item.startAt) * PCM_SAMPLE_RATE

      item.node?.stop()
      item.node?.disconnect()

      return {
        samples: item.samples.slice(Math.round(heard)),
        text: item.isStarted ? '' : item.text,
        kind: item.kind,
      }
    })

    scheduled = []
    endsAt = 0

    return unheard
  }

  /** The kinds of sound that the user has not heard to the end. */
  function listWaitingKinds(): VoiceTextKind[] {
    return [...scheduled, ...queue]
      .filter(item => item.samples.length > 0)
      .map(item => item.kind)
  }

  const timer = setInterval(tick, TICK_MS)

  return {
    play(
      samples: Float32Array<ArrayBuffer>,
      text: string = '',
      kind: VoiceTextKind = 'talk',
    ) {
      queue.push({ samples, text, kind })
      schedule()
    },
    pause() {
      reportStarted()
      isPaused = true
      queue = [...takeBack(), ...queue]
    },
    resume() {
      isPaused = false
      schedule()
    },
    /** Throws away everything that was not heard yet. */
    clear() {
      reportStarted()
      takeBack()
      queue = []
      isPaused = false
    },
    /** What plays now, or goes on after the pause. */
    getPlayingKind: () => listWaitingKinds()[0] ?? null,
    isWaiting: (kind: VoiceTextKind) => listWaitingKinds().includes(kind),
    getWaitingSeconds() {
      const queued = queue.reduce((sum, item) => sum + item.samples.length, 0)

      return Math.max(0, endsAt - context.currentTime)
        + queued / PCM_SAMPLE_RATE
    },
    stop() {
      clearInterval(timer)
      takeBack()
      queue = []
      silence.stop()
      silence.disconnect()
      speaker.pause()
      speaker.srcObject = null
    },
  }
}

export type PcmPlayer = ReturnType<typeof createPcmPlayer>
