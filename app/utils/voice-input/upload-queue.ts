export interface VoiceInputPhraseJob {
  sequence: number
  wav: Uint8Array
}

export interface VoiceInputUploadQueueOptions<Result> {
  upload: (job: VoiceInputPhraseJob, signal: AbortSignal) => Promise<Result>
  onResult: (job: VoiceInputPhraseJob, result: Result) => void
  onError: (job: VoiceInputPhraseJob, exception: unknown) => void
  maxWaiting?: number
  maxFailed?: number
}

const DEFAULT_MAX_WAITING = 5
const DEFAULT_MAX_FAILED = 3

/**
 * Sends phrases one at a time, in order, so text lands in the order it was
 * spoken and a slow connection never fans out parallel requests. Failed
 * phrases stay in memory (never in browser storage) for Retry, at most
 * three; more than five phrases waiting means the connection cannot keep up.
 */
export class VoiceInputUploadQueue<Result> {
  private readonly waiting: VoiceInputPhraseJob[] = []
  private readonly failedJobs: VoiceInputPhraseJob[] = []
  private running: Promise<void> | null = null
  private controller: AbortController | null = null
  private readonly maxWaiting: number
  private readonly maxFailed: number

  constructor(private readonly options: VoiceInputUploadQueueOptions<Result>) {
    this.maxWaiting = options.maxWaiting ?? DEFAULT_MAX_WAITING
    this.maxFailed = options.maxFailed ?? DEFAULT_MAX_FAILED
  }

  get pendingCount(): number {
    return this.waiting.length + (this.running ? 1 : 0)
  }

  /** Phrases not sent yet, without the one being uploaded. */
  get waitingCount(): number {
    return this.waiting.length
  }

  get isBusy(): boolean {
    return this.running !== null
  }

  get failed(): readonly VoiceInputPhraseJob[] {
    return this.failedJobs
  }

  /** Adds a phrase. Returns false when too many phrases are waiting. */
  enqueue(job: VoiceInputPhraseJob): boolean {
    if (this.waiting.length >= this.maxWaiting) {
      return false
    }

    this.waiting.push(job)
    this.pump()

    return true
  }

  retryFailed() {
    const jobs = this.failedJobs.splice(0)

    for (const job of jobs) {
      this.waiting.push(job)
    }

    this.pump()
  }

  dropFailed() {
    this.failedJobs.length = 0
  }

  /** Resolves once every queued phrase has finished, or after `timeout`. */
  async idle(timeoutMs?: number): Promise<void> {
    const wait = (async () => {
      while (this.running) {
        await this.running
      }
    })()

    if (!timeoutMs) {
      return wait
    }

    await Promise.race([
      wait,
      new Promise<void>((resolve) => {
        setTimeout(resolve, timeoutMs)
      }),
    ])
  }

  /** Drops waiting phrases and aborts the one in flight. */
  clear() {
    this.waiting.length = 0
    this.failedJobs.length = 0
    this.controller?.abort()
  }

  private pump() {
    if (this.running || this.waiting.length === 0) {
      return
    }

    this.running = this.drain().finally(() => {
      this.running = null
      this.controller = null
    })
  }

  private async drain() {
    while (this.waiting.length > 0) {
      const job = this.waiting.shift() as VoiceInputPhraseJob

      this.controller = new AbortController()

      try {
        const result = await this.options.upload(job, this.controller.signal)

        this.options.onResult(job, result)
      } catch (exception) {
        if (this.controller.signal.aborted) {
          continue
        }

        if (this.failedJobs.length < this.maxFailed) {
          this.failedJobs.push(job)
        }

        this.options.onError(job, exception)
      }
    }
  }
}
