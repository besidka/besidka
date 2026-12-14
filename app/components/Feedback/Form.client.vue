<template>
  <div
    ref="root"
    class="flex min-h-0 flex-col gap-3"
    data-testid="feedback-form-root"
    @paste="onPaste"
  >
    <div
      v-if="result"
      class="flex min-h-0 flex-col gap-3"
      :class="{ 'px-1': variant === 'dialog' }"
      data-testid="feedback-success"
    >
      <div
        class="alert alert-success alert-soft items-start"
        role="status"
      >
        <Icon
          name="lucide:circle-check"
          size="18"
          class="mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div>
          <p class="font-medium">
            {{ successTitle }}
          </p>
          <p
            v-for="line in successLines"
            :key="line"
            class="text-sm"
          >
            {{ line }}
          </p>
        </div>
      </div>
      <div
        class="flex flex-wrap justify-end gap-3"
        :class="{ 'modal-action mt-0': variant === 'dialog' }"
      >
        <button
          type="button"
          class="btn btn-ghost btn-sm min-h-6 hitslop"
          data-testid="feedback-send-more"
          @click="onSendMore"
        >
          Send more feedback
        </button>
        <button
          v-if="variant === 'dialog'"
          ref="doneButton"
          type="button"
          class="btn btn-primary btn-sm min-h-6 hitslop"
          data-testid="feedback-done"
          @click="emit('done')"
        >
          Done
        </button>
      </div>
    </div>

    <form
      v-else
      class="flex min-h-0 flex-col gap-1"
      novalidate
      data-testid="feedback-form"
      @submit.prevent="onSubmit"
    >
      <div
        class="flex min-h-0 flex-col gap-1 *:shrink-0"
        :class="{ 'relative flex-1 overflow-y-auto px-1': variant === 'dialog' }"
        data-testid="feedback-fields"
      >
        <FeedbackStarRating
          v-model="rating"
          :error="fieldErrors.rating"
          :error-id="`${formId}-rating-error`"
        />

        <fieldset class="fieldset">
          <label
            class="fieldset-legend"
            :for="`${formId}-message`"
          >
            {{ isLowRating
              ? 'What went wrong? (required)'
              : 'Your message (optional)' }}
          </label>
          <textarea
            :id="`${formId}-message`"
            v-model="message"
            class="js-feedback-message textarea max-h-60 w-full"
            rows="5"
            :maxlength="FEEDBACK_MESSAGE_MAX"
            placeholder="What works, what is wrong, or what you miss."
            :aria-invalid="fieldErrors.message ? 'true' : undefined"
            :aria-describedby="messageDescribedBy"
            data-testid="feedback-message"
          />
          <p
            v-if="message.length >= FEEDBACK_MESSAGE_COUNTER_FROM"
            :id="`${formId}-message-count`"
            class="flex justify-end text-xs text-base-content/70"
            data-testid="feedback-message-count"
          >
            <span aria-live="polite">
              {{ formatCount(message.length) }} /
              {{ formatCount(FEEDBACK_MESSAGE_MAX) }}
            </span>
          </p>
          <p
            v-if="fieldErrors.message"
            :id="`${formId}-message-error`"
            class="text-error text-xs"
            data-testid="feedback-message-error"
          >
            {{ fieldErrors.message }}
          </p>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            Screenshots (optional)
          </legend>
          <div class="flex flex-wrap items-center gap-3">
            <UiButton
              text="Add screenshots"
              size="sm"
              mode="default"
              outline
              normal-case
              icon-name="lucide:image-plus"
              class="hitslop"
              :disabled="isAtImageLimit || isSending"
              data-testid="feedback-add-images"
              @click="fileInput?.click()"
            />
            <span class="text-xs text-base-content/70">
              {{ images.length }} of {{ FEEDBACK_IMAGES_MAX }}
              <template v-if="$device.isDesktop">
                · or drop images anywhere, or paste
              </template>
            </span>
            <input
              ref="fileInput"
              type="file"
              class="hidden"
              multiple
              accept="image/png,image/jpeg,image/webp"
              data-testid="feedback-file-input"
              @change="onFilesPicked"
            >
          </div>
          <p class="text-xs text-base-content/70">
            Crop out private details and other people before you attach a
            screenshot. Screenshots are sent only together with a message.
          </p>
          <ul
            v-if="images.length || convertingCount"
            class="grid gap-2"
            aria-label="Attached screenshots"
            data-testid="feedback-images"
          >
            <li
              v-for="image in images"
              :key="image.id"
              class="flex min-h-14 items-center gap-3"
              :data-testid="`feedback-image-${image.id}`"
            >
              <img
                :src="image.previewUrl"
                alt=""
                class="size-14 shrink-0 rounded-box border border-base-300 object-cover"
              >
              <span class="grid min-w-0 grow">
                <span class="truncate text-sm">{{ image.name }}</span>
                <span class="text-xs text-base-content/70">
                  {{ formatSize(image.size) }}
                </span>
              </span>
              <UiCountdownButton
                text="Remove"
                :action-text="`Removing ${image.name}`"
                size="xs"
                ghost
                class="hitslop shrink-0"
                :disabled="isSending"
                :data-testid="`feedback-image-remove-${image.id}`"
                @confirm="removeImage(image.id)"
              />
            </li>
            <li
              v-for="index in convertingCount"
              :key="`converting-${index}`"
              class="flex min-h-14 items-center gap-3 text-sm text-base-content/70"
            >
              <span
                class="loading loading-spinner loading-sm"
                aria-hidden="true"
              />
              Preparing the image
            </li>
          </ul>
          <p
            v-for="problem in imageProblems"
            :key="problem"
            class="text-error text-xs"
            role="alert"
          >
            {{ problem }}
          </p>
          <p
            v-if="imagesWithoutMessage"
            class="alert alert-warning alert-soft text-sm"
            role="status"
            data-testid="feedback-images-need-message"
          >
            <Icon
              name="lucide:triangle-alert"
              size="16"
              class="shrink-0"
              aria-hidden="true"
            />
            <span>
              Screenshots are sent only with a message. Write a few words, or
              they will be left out.
            </span>
          </p>
        </fieldset>

        <fieldset class="fieldset">
          <label
            class="fieldset-legend"
            :for="`${formId}-name`"
          >
            Name (optional)
          </label>
          <input
            :id="`${formId}-name`"
            v-model="nameField"
            type="text"
            class="input w-full"
            :maxlength="FEEDBACK_NAME_MAX"
            autocomplete="name"
            :aria-describedby="`${formId}-account`"
            data-testid="feedback-name"
          >
          <p
            :id="`${formId}-account`"
            class="text-xs text-base-content/70"
            data-testid="feedback-account-line"
          >
            Sent with your account<template v-if="user?.email">
              ({{ user.email }})</template>, so I can reply by email.
          </p>
        </fieldset>

        <AuthTurnstile
          v-if="needsTurnstile"
          ref="turnstile"
          :action="FEEDBACK_TURNSTILE_ACTION"
        />

        <p class="text-xs text-base-content/70">
          I read every message myself. How feedback is handled:
          <NuxtLink
            to="/privacy-policy#feedback-and-ratings"
            class="link"
            target="_blank"
          >Privacy Policy</NuxtLink>. To report illegal content, use Report on
          it instead.
        </p>

        <div
          v-if="serverError"
          class="alert alert-error alert-soft items-start"
          role="alert"
          data-testid="feedback-error"
        >
          <Icon
            name="lucide:circle-alert"
            size="18"
            class="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <div class="min-w-0">
            <p class="font-medium">
              {{ serverError.message }}
            </p>
            <p
              v-if="serverError.why"
              class="text-sm"
            >
              {{ serverError.why }}
            </p>
          </div>
        </div>

        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ announcement }}
        </p>
      </div>

      <div
        class="flex flex-wrap justify-end gap-3 pt-2"
        :class="variant === 'dialog'
          ? 'modal-action mt-1 shrink-0 bg-base-100 px-1'
          : 'mt-1'"
      >
        <button
          v-if="variant === 'dialog'"
          type="button"
          class="btn btn-ghost btn-sm min-h-6 hitslop"
          :disabled="isSending"
          data-testid="feedback-cancel"
          @click="emit('cancel')"
        >
          Cancel
        </button>
        <button
          type="submit"
          class="btn btn-primary btn-sm min-h-6 hitslop"
          :disabled="isSending || convertingCount > 0 || cooldownSeconds > 0"
          data-testid="feedback-submit"
        >
          <span
            v-if="isSending"
            class="loading loading-spinner loading-xs"
            aria-hidden="true"
          />
          {{ submitLabel }}
        </button>
      </div>
    </form>

    <LazyChatInputFilesDropZone
      v-if="variant === 'page' && $device.isDesktop && !result && !isSending"
      title="Drop images to attach"
      :description="`PNG, JPEG or WebP, up to ${FEEDBACK_IMAGES_MAX} images`"
      @files-dropped="addFiles"
    />
  </div>
</template>

<script setup lang="ts">
import {
  FEEDBACK_IMAGES_MAX,
  FEEDBACK_MESSAGE_COUNTER_FROM,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_NAME_MAX,
  FEEDBACK_TURNSTILE_ACTION,
} from '#shared/utils/feedback'
import type { FeedbackWebChannel } from '#shared/utils/feedback'
import type TurnstileComponent from '~/components/Auth/Turnstile.client.vue'

const props = defineProps<{
  variant: 'page' | 'dialog'
  channel: FeedbackWebChannel
}>()

const emit = defineEmits<{
  cancel: []
  done: []
}>()

const { user } = useAuth()
const turnstileSiteKey = useRuntimeConfig().public.turnstileSiteKey
const formId = useId()
const root = useTemplateRef<HTMLDivElement>('root')
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const doneButton = useTemplateRef<HTMLButtonElement>('doneButton')
const turnstile = ref<InstanceType<typeof TurnstileComponent> | null>(null)
const { requestToken } = useCaptcha(() => turnstile.value)
const now = useNow({
  scheduler: (callback) => {
    return useIntervalFn(callback, 1000)
  },
})
const imageProblems = shallowRef<string[]>([])
const numberFormat = new Intl.NumberFormat('en-US')

const {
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
  imagesWithoutMessage,
  isRatingOnly,
  addFiles: addDraftFiles,
  removeImage,
  startOver,
  submit,
} = useFeedbackForm()

const needsTurnstile = computed<boolean>(() => {
  return !!turnstileSiteKey
})

const nameField = computed<string>({
  get() {
    return name.value ?? ''
  },
  set(value) {
    name.value = value
  },
})

const isAtImageLimit = computed<boolean>(() => {
  return images.value.length + convertingCount.value >= FEEDBACK_IMAGES_MAX
})

const cooldownSeconds = computed<number>(() => {
  return Math.max(
    0,
    Math.ceil((nextAllowedAt.value - now.value.getTime()) / 1000),
  )
})

const submitLabel = computed<string>(() => {
  if (cooldownSeconds.value > 0) {
    return `Send again in ${cooldownSeconds.value} s`
  }

  return isRatingOnly.value ? 'Send rating' : 'Send feedback'
})

const messageDescribedBy = computed<string | undefined>(() => {
  const ids = [
    message.value.length >= FEEDBACK_MESSAGE_COUNTER_FROM
      ? `${formId}-message-count`
      : null,
    fieldErrors.value.message ? `${formId}-message-error` : null,
  ].filter(Boolean)

  return ids.length > 0 ? ids.join(' ') : undefined
})

const successTitle = computed<string>(() => {
  if (!result.value?.hasMessage) {
    return 'Thank you for rating Besidka.'
  }

  return 'Thank you. Your feedback was sent.'
})

const successLines = computed<string[]>(() => {
  const value = result.value

  if (!value) {
    return []
  }

  const lines: string[] = []

  if (value.receiptSent && value.receiptEmail) {
    lines.push(`A copy is on its way to ${value.receiptEmail}.`)
  }

  if (value.imagesDropped > 0) {
    lines.push('The screenshots were not sent because there was no message.')
  }

  if (value.imagesFailed > 0) {
    const total = value.imagesFailed + value.imagesStored

    lines.push(`${value.imagesFailed} of ${total} screenshots could not be `
      + 'saved.')
  }

  return lines
})

function formatCount(value: number): string {
  return numberFormat.format(value)
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

async function addFiles(files: File[]) {
  imageProblems.value = await addDraftFiles(files)
}

async function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])

  input.value = ''
  await addFiles(files)
}

async function onPaste(event: ClipboardEvent) {
  const files = Array.from(event.clipboardData?.items ?? [])
    .filter((item) => {
      return item.kind === 'file' && item.type.startsWith('image/')
    })
    .map((item, index) => {
      const file = item.getAsFile()

      if (!file) {
        return null
      }

      return file.name && file.name !== 'image.png'
        ? file
        : new File([file], `Pasted image ${index + 1}.png`, {
          type: file.type,
        })
    })
    .filter((file): file is File => {
      return file !== null
    })

  if (files.length === 0) {
    return
  }

  event.preventDefault()
  await addFiles(files)
}

async function focusFirstError(found: Partial<Record<string, string>>) {
  await nextTick()

  const selector = found.rating
    ? '.js-feedback-first-star'
    : found.message ? '.js-feedback-message' : null

  if (!selector) {
    return
  }

  root.value?.querySelector<HTMLElement>(selector)
    ?.focus({ preventScroll: false })
}

async function onSubmit() {
  const found = await submit({
    channel: props.channel,
    requestToken,
  })

  if (Object.keys(found).length > 0) {
    await focusFirstError(found)

    return
  }

  if (serverError.value) {
    turnstile.value?.reset()

    return
  }

  if (result.value && props.variant === 'dialog') {
    await nextTick()
    doneButton.value?.focus()
  }
}

async function onSendMore() {
  startOver()
  imageProblems.value = []
  await nextTick()
  focusFirstStar()
}

function focusFirstStar() {
  root.value?.querySelector<HTMLElement>('.js-feedback-first-star')
    ?.focus({ preventScroll: true })
}

defineExpose({
  addFiles,
  focusFirstStar,
})
</script>
