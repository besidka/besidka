import { parseError } from 'evlog'
import {
  FEEDBACK_IMAGES_MAX,
  validateFeedbackInput,
} from '#shared/utils/feedback'
import type { FeedbackWebChannel } from '#shared/utils/feedback'
import {
  FeedbackImageError,
  checkFeedbackImageSource,
  convertFeedbackImage,
} from '~/utils/feedback-image'

const FEEDBACK_TURNSTILE_HEADER = 'x-captcha-response'

export interface FeedbackDraftImage {
  id: string
  name: string
  size: number
  previewUrl: string
  file: File
}

export interface FeedbackSendResult {
  hasMessage: boolean
  hasRating: boolean
  receiptSent: boolean
  receiptEmail: string | null
  imagesStored: number
  imagesFailed: number
  imagesDropped: number
}

export interface FeedbackServerError {
  message: string
  why?: string
}

export type FeedbackField = 'rating' | 'message'

const SERVER_RETRY_FALLBACK_SECONDS = 60

function createSubmissionKey(): string {
  return crypto.randomUUID()
}

function detectDevice(): 'desktop' | 'tablet' | 'phone' {
  const width = window.innerWidth

  if (width < 640) {
    return 'phone'
  }

  return width < 1024 ? 'tablet' : 'desktop'
}

function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)')?.matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function readRetryAfter(exception: unknown): number {
  const response = (exception as {
    response?: { headers?: Headers }
  })?.response
  const header = response?.headers?.get?.('retry-after')
  const seconds = Number(header)

  return Number.isFinite(seconds) && seconds > 0
    ? seconds
    : SERVER_RETRY_FALLBACK_SECONDS
}

function readStatus(exception: unknown): number | undefined {
  const value = exception as { status?: number, statusCode?: number }

  return value?.status ?? value?.statusCode
}

/**
 * The one feedback draft shared by the Help page form and the dialog: the
 * stars, the message, the name, the picked screenshots, the cooldown and
 * the last result. Kept in memory until it is sent or the page reloads;
 * nothing goes to storage.
 */
export function useFeedbackForm() {
  const { user } = useAuth()
  const route = useRoute()
  const runtimeConfig = useRuntimeConfig()
  const rating = useState<number | null>('feedback-form:rating', () => null)
  const message = useState<string>('feedback-form:message', () => '')
  const name = useState<string | null>('feedback-form:name', () => null)
  const images = useState<FeedbackDraftImage[]>(
    'feedback-form:images',
    () => [],
  )
  const convertingCount = useState<number>(
    'feedback-form:converting',
    () => 0,
  )
  const isSending = useState<boolean>('feedback-form:sending', () => false)
  const nextAllowedAt = useState<number>('feedback-form:next', () => 0)
  const result = useState<FeedbackSendResult | null>(
    'feedback-form:result',
    () => null,
  )
  const serverError = useState<FeedbackServerError | null>(
    'feedback-form:error',
    () => null,
  )
  const fieldErrors = useState<Partial<Record<FeedbackField, string>>>(
    'feedback-form:field-errors',
    () => ({}),
  )
  const hasTriedSubmit = useState<boolean>('feedback-form:tried', () => false)
  const submissionKey = useState<string>(
    'feedback-form:submission-key',
    () => '',
  )
  const announcement = useState<string>('feedback-form:announcement', () => '')

  if (name.value === null && user.value) {
    name.value = user.value.name ?? ''
  }

  const isLowRating = computed<boolean>(() => {
    return rating.value !== null && rating.value <= 2
  })

  const hasMessage = computed<boolean>(() => {
    return message.value.trim().length > 0
  })

  const imagesWithoutMessage = computed<boolean>(() => {
    return images.value.length > 0 && !hasMessage.value
  })

  const isRatingOnly = computed<boolean>(() => {
    return rating.value !== null && !hasMessage.value
  })

  function validate(): Partial<Record<FeedbackField, string>> {
    const validation = validateFeedbackInput({
      rating: rating.value,
      message: message.value,
      imageCount: images.value.length,
    })

    if (validation.ok || !validation.field || !validation.message) {
      return {}
    }

    return { [validation.field]: validation.message }
  }

  watch([rating, message, () => images.value.length], () => {
    if (hasTriedSubmit.value) {
      fieldErrors.value = validate()
    }
  })

  async function addFiles(files: File[]): Promise<string[]> {
    const problems: string[] = []

    for (const file of files) {
      if (images.value.length + convertingCount.value >= FEEDBACK_IMAGES_MAX) {
        problems.push(
          `You can attach up to ${FEEDBACK_IMAGES_MAX} screenshots.`,
        )

        break
      }

      const sourceProblem = checkFeedbackImageSource(file)

      if (sourceProblem) {
        problems.push(sourceProblem)

        continue
      }

      convertingCount.value += 1

      try {
        const converted = await convertFeedbackImage(file)

        images.value = [...images.value, {
          id: crypto.randomUUID(),
          name: converted.name,
          size: converted.size,
          previewUrl: URL.createObjectURL(converted),
          file: markRaw(converted),
        }]
        announcement.value = `Screenshot added, ${images.value.length} of `
          + `${FEEDBACK_IMAGES_MAX}`
      } catch (exception) {
        problems.push(exception instanceof FeedbackImageError
          ? exception.message
          : `"${file.name || 'Pasted image'}" could not be opened as an image.`)
      } finally {
        convertingCount.value -= 1
      }
    }

    return problems
  }

  function removeImage(id: string) {
    const image = images.value.find((entry) => {
      return entry.id === id
    })

    if (!image) {
      return
    }

    URL.revokeObjectURL(image.previewUrl)
    images.value = images.value.filter((entry) => {
      return entry.id !== id
    })
    announcement.value = 'Screenshot removed'
  }

  function clearDraft() {
    for (const image of images.value) {
      URL.revokeObjectURL(image.previewUrl)
    }

    rating.value = null
    message.value = ''
    images.value = []
    fieldErrors.value = {}
    serverError.value = null
    hasTriedSubmit.value = false
    submissionKey.value = ''
  }

  function startOver() {
    clearDraft()
    result.value = null
  }

  function buildContext(): string {
    const matchedPath = route.matched.at(-1)?.path ?? route.path

    return JSON.stringify({
      path: matchedPath.slice(0, 120),
      device: detectDevice(),
      standalone: isStandalone(),
      build: runtimeConfig.app.buildId,
    })
  }

  function buildBody(channel: FeedbackWebChannel): FormData {
    const body = new FormData()

    body.append('channel', channel)
    body.append('submissionKey', submissionKey.value)
    body.append('context', buildContext())

    if (rating.value !== null) {
      body.append('rating', String(rating.value))
    }

    if (hasMessage.value) {
      body.append('message', message.value.trim())

      for (const image of images.value) {
        body.append('images', image.file, image.name)
      }
    }

    if (name.value?.trim()) {
      body.append('name', name.value.trim())
    }

    return body
  }

  function applyServerError(exception: unknown) {
    const status = readStatus(exception)
    const parsedException = parseError(exception)

    if (status === 429) {
      nextAllowedAt.value = Date.now() + readRetryAfter(exception) * 1000
    }

    if (status === 401) {
      serverError.value = { message: 'Sign in again to send feedback.' }

      return
    }

    if (status === 404) {
      serverError.value = {
        message: 'Feedback is not available right now.',
      }

      return
    }

    if (!status || status >= 500) {
      serverError.value = {
        message: 'Your feedback was not sent. Your text is kept. Try again.',
        why: parsedException.why,
      }

      return
    }

    serverError.value = {
      message: parsedException.message || 'Your feedback was not sent.',
      why: parsedException.why,
    }
  }

  /**
   * Validates, then sends the draft as multipart form data. Returns the
   * field errors (empty when it was sent or the server refused it); the
   * caller focuses the first invalid field. A failed send keeps the draft.
   */
  async function submit(input: {
    channel: FeedbackWebChannel
    requestToken: () => Promise<string | null>
  }): Promise<Partial<Record<FeedbackField, string>>> {
    if (isSending.value || convertingCount.value > 0) {
      return {}
    }

    hasTriedSubmit.value = true
    serverError.value = null

    const found = validate()

    fieldErrors.value = found

    if (Object.keys(found).length > 0) {
      return found
    }

    if (!navigator.onLine) {
      serverError.value = {
        message: 'You are offline. Your text is kept. Try again when you are '
          + 'back online.',
      }

      return {}
    }

    isSending.value = true

    try {
      const token = await input.requestToken()

      if (token === null) {
        return {}
      }

      if (!submissionKey.value) {
        submissionKey.value = createSubmissionKey()
      }

      const imagesLeftOut = hasMessage.value ? 0 : images.value.length
      const response = await $fetch('/api/v1/feedback', {
        method: 'POST',
        body: buildBody(input.channel),
        headers: token ? { [FEEDBACK_TURNSTILE_HEADER]: token } : {},
      })

      result.value = {
        hasMessage: response.hasMessage,
        hasRating: response.hasRating,
        receiptSent: response.receiptSent,
        receiptEmail: response.receiptSent ? user.value?.email ?? null : null,
        imagesStored: response.imagesStored,
        imagesFailed: response.imagesFailed,
        imagesDropped: Math.max(response.imagesDropped, imagesLeftOut),
      }
      nextAllowedAt.value = Date.now() + response.retryAfter * 1000
      clearDraft()
    } catch (exception) {
      applyServerError(exception)
    } finally {
      isSending.value = false
    }

    return {}
  }

  return {
    rating,
    message,
    name,
    images,
    convertingCount,
    isSending,
    nextAllowedAt,
    result,
    serverError,
    fieldErrors,
    announcement,
    isLowRating,
    hasMessage,
    imagesWithoutMessage,
    isRatingOnly,
    addFiles,
    removeImage,
    startOver,
    submit,
  }
}
