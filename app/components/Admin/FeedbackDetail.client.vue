<template>
  <div
    class="grid gap-4 py-3"
    data-testid="admin-feedback-detail"
  >
    <div
      v-if="status === 'pending' && !feedback"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-16 w-full" />
      <div class="skeleton skeleton--default h-48 w-full" />
    </div>
    <div
      v-else-if="error || !feedback"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-feedback-detail-error"
    >
      <span class="grow">This feedback did not load.</span>
      <button
        type="button"
        class="btn btn-sm hitslop"
        @click="refresh()"
      >
        Retry
      </button>
    </div>
    <template v-else>
      <header class="grid gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            v-if="feedback.rating !== null"
            class="badge badge-soft badge-sm"
            :class="{ 'badge-error': isLowFeedbackStars(feedback.rating) }"
          >
            <Icon
              name="lucide:star"
              size="12"
              aria-hidden="true"
            />
            {{ formatFeedbackStars(feedback.rating) }}
          </span>
          <span class="badge badge-soft badge-sm">
            {{ feedback.channelLabel }}
          </span>
          <span
            class="badge badge-soft badge-sm"
            data-testid="admin-feedback-detail-status"
          >
            {{ FEEDBACK_STATUS_LABELS[feedback.status] }}
          </span>
        </div>
        <p class="text-xs text-base-content/70">
          {{ feedback.id }} ·
          <UiLocalDate
            :value="feedback.createdAt"
            with-time
          />
        </p>
      </header>

      <dl class="grid gap-2 text-sm sm:grid-cols-[8rem_1fr]">
        <dt class="text-base-content/70">
          Name
        </dt>
        <dd class="break-words">
          {{ feedback.name ?? '—' }}
        </dd>
        <dt class="text-base-content/70">
          Account
        </dt>
        <dd class="break-all">
          {{ describeFeedbackAccount(feedback) }}
          <span
            v-if="feedback.userId !== null"
            class="block text-xs opacity-70"
          >
            account #{{ feedback.userId }}
          </span>
        </dd>
        <dt class="text-base-content/70">
          Sent from
        </dt>
        <dd class="break-words">
          {{ feedback.channelLabel }}
        </dd>
        <template v-if="feedback.context">
          <dt class="text-base-content/70">
            Context
          </dt>
          <dd
            class="break-all"
            data-testid="admin-feedback-detail-context"
          >
            {{ describeContext(feedback.context) }}
          </dd>
        </template>
        <dt class="text-base-content/70">
          Emails
        </dt>
        <dd>
          {{ feedback.receiptSentAt ? 'Receipt sent' : 'No receipt' }}
          <span class="block text-xs opacity-70">
            {{ feedback.ownerNotifiedAt
              ? 'Support mailbox notified'
              : 'Support mailbox not notified' }}
          </span>
        </dd>
      </dl>

      <section
        v-if="feedback.message"
        class="grid gap-1"
      >
        <h3 class="text-sm font-medium">
          Message
        </h3>
        <p
          class="rounded-box bg-base-200/60 p-3 text-sm break-words whitespace-pre-wrap"
          data-testid="admin-feedback-detail-message"
        >
          {{ feedback.message }}
        </p>
      </section>

      <section
        v-if="feedback.images.length || feedback.imagesDeletedAt"
        class="grid gap-2"
      >
        <h3 class="text-sm font-medium">
          Screenshots
        </h3>
        <p
          v-if="!feedback.images.length"
          class="text-sm text-base-content/70"
        >
          Deleted on
          <UiLocalDate :value="feedback.imagesDeletedAt!" />.
        </p>
        <template v-else>
          <ul
            class="grid grid-cols-3 gap-2"
            data-testid="admin-feedback-detail-images"
          >
            <li
              v-for="(image, index) in feedback.images"
              :key="image.name"
            >
              <button
                type="button"
                class="block aspect-square w-full overflow-hidden rounded-box border border-base-300 bg-base-200 focus-visible:outline-2 focus-visible:outline-primary"
                :aria-label="`Open screenshot ${index + 1}`"
                @click="openImage(index)"
              >
                <img
                  :src="imageUrl(image.name)"
                  :alt="`Screenshot ${index + 1}`"
                  class="size-full object-cover"
                  loading="lazy"
                >
              </button>
            </li>
          </ul>
          <div>
            <UiCountdownButton
              text="Delete screenshots"
              action-text="Deleting the screenshots"
              icon-name="lucide:trash-2"
              :icon-size="16"
              size="sm"
              outline
              class="hitslop"
              :disabled="isBusy"
              data-testid="admin-feedback-delete-images"
              @confirm="onDeleteImages"
            />
          </div>
        </template>
      </section>

      <section
        v-if="feedback.ratingHistory.length"
        class="grid gap-1"
      >
        <h3 class="text-sm font-medium">
          Rating history of this account
        </h3>
        <ol
          class="grid gap-1 text-sm"
          data-testid="admin-feedback-detail-history"
        >
          <li
            v-for="(entry, index) in feedback.ratingHistory"
            :key="index"
            class="flex flex-wrap items-center gap-2"
          >
            <span class="tabular-nums">
              {{ entry.previousRating === null
                ? formatFeedbackStars(entry.rating)
                : `${entry.previousRating} → ${entry.rating}` }}
            </span>
            <span
              class="badge badge-soft badge-sm"
              :class="{
                'badge-success': entry.change === 'up',
                'badge-error': entry.change === 'down',
              }"
            >
              {{ FEEDBACK_CHANGE_LABELS[entry.change] }}
            </span>
            <span class="text-xs text-base-content/70">
              {{ FEEDBACK_CHANNEL_LABELS[entry.channel] }}
            </span>
            <span class="ml-auto text-xs text-base-content/70">
              <UiLocalDate :value="entry.createdAt" />
            </span>
          </li>
        </ol>
      </section>

      <section
        v-if="feedback.replies.length"
        class="grid gap-2"
      >
        <h3 class="text-sm font-medium">
          Replies
        </h3>
        <ul
          class="grid gap-2"
          data-testid="admin-feedback-detail-replies"
        >
          <li
            v-for="reply in feedback.replies"
            :key="reply.id"
            class="grid gap-1 rounded-box bg-base-200/60 p-3"
          >
            <p class="text-sm break-words whitespace-pre-wrap">
              {{ reply.body }}
            </p>
            <div class="flex flex-wrap items-center gap-2 text-xs text-base-content/70">
              <UiLocalDate
                :value="reply.createdAt"
                with-time
              />
              <span
                :class="{ 'text-error': reply.emailStatus === 'failed' }"
              >
                {{ FEEDBACK_REPLY_STATUS_LABELS[reply.emailStatus] }}
              </span>
              <button
                v-if="reply.emailStatus === 'failed' && feedback.canReply"
                type="button"
                class="btn btn-xs hitslop ml-auto"
                :disabled="isBusy"
                :data-testid="`admin-feedback-resend-${reply.id}`"
                @click="onResend(reply.id)"
              >
                Send again
              </button>
            </div>
          </li>
        </ul>
      </section>

      <form
        v-if="feedback.canReply && feedback.message"
        class="bubble rounded-box grid gap-3 p-4"
        data-testid="admin-feedback-reply-form"
        @submit.prevent="onReply"
      >
        <label
          class="font-medium"
          :for="`${formId}-reply`"
        >
          Reply
        </label>
        <textarea
          :id="`${formId}-reply`"
          v-model="replyBody"
          class="textarea w-full"
          rows="5"
          :maxlength="FEEDBACK_REPLY_MAX"
          :aria-describedby="`${formId}-reply-hint`"
          data-testid="admin-feedback-reply-body"
        />
        <p
          :id="`${formId}-reply-hint`"
          class="text-xs text-base-content/70"
        >
          Goes from the support address to
          {{ feedback.account?.email }}. The answer arrives in the support
          mailbox.
        </p>
        <label class="label cursor-pointer gap-2 text-sm text-base-content pointer-coarse:min-h-12">
          <input
            v-model="closeAfterReply"
            type="checkbox"
            class="checkbox checkbox-sm"
            data-testid="admin-feedback-reply-close"
          >
          Close after sending
        </label>
        <div class="flex justify-end">
          <button
            type="submit"
            class="btn btn-sm btn-primary hitslop"
            :disabled="!replyBody.trim() || isBusy"
            data-testid="admin-feedback-reply-submit"
          >
            Send reply
          </button>
        </div>
      </form>
      <p
        v-else-if="feedback.replyBlockedReason && feedback.message"
        class="text-sm text-base-content/70"
        data-testid="admin-feedback-reply-blocked"
      >
        {{ feedback.replyBlockedReason }}
      </p>

      <form
        class="bubble rounded-box grid gap-3 p-4"
        data-testid="admin-feedback-note-form"
        @submit.prevent="onSaveNote"
      >
        <label
          class="font-medium"
          :for="`${formId}-note`"
        >
          Private note
        </label>
        <textarea
          :id="`${formId}-note`"
          v-model="note"
          class="textarea w-full"
          rows="3"
          :maxlength="FEEDBACK_NOTE_MAX"
          data-testid="admin-feedback-note"
        />
        <div class="flex justify-end">
          <button
            type="submit"
            class="btn btn-sm hitslop"
            :disabled="isBusy || note === (feedback.adminNote ?? '')"
            data-testid="admin-feedback-note-save"
          >
            Save note
          </button>
        </div>
      </form>

      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="btn btn-sm hitslop"
          :disabled="isBusy"
          data-testid="admin-feedback-status-toggle"
          @click="onToggleStatus"
        >
          {{ feedback.status === 'open' ? 'Close' : 'Reopen' }}
        </button>
        <UiCountdownButton
          text="Delete feedback"
          action-text="Deleting this feedback"
          icon-name="lucide:trash-2"
          :icon-size="16"
          size="sm"
          outline
          class="hitslop ml-auto"
          :disabled="isBusy"
          data-testid="admin-feedback-delete"
          @confirm="onDelete"
        />
      </div>
      <p class="text-xs text-base-content/70">
        Delete removes the message, the replies, the screenshots and the
        ratings this feedback added, for good.
      </p>
    </template>

    <LazyChatImagePreview
      v-if="previewIndex !== null && previewImage"
      v-model:open="isPreviewOpen"
      :src="imageUrl(previewImage.name)"
      :download-url="imageUrl(previewImage.name)"
      :alt="`Screenshot ${previewIndex + 1}`"
      :filename="previewImage.name"
      :position="{ index: previewIndex, total: feedback?.images.length ?? 0 }"
      @navigate="onNavigate"
    />
  </div>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import {
  describeFeedbackEmailError,
  FEEDBACK_CHANNEL_LABELS,
  FEEDBACK_NOTE_MAX,
  FEEDBACK_REPLY_MAX,
} from '#shared/utils/feedback'
import {
  FEEDBACK_CHANGE_LABELS,
  FEEDBACK_REPLY_STATUS_LABELS,
  FEEDBACK_STATUS_LABELS,
  describeFeedbackAccount,
  formatFeedbackStars,
  isLowFeedbackStars,
} from '~/utils/admin-feedback'

const props = defineProps<{
  feedbackId: string
  onChanged?: () => unknown
  onDeleted?: () => unknown
}>()

const formId = useId()
const replyBody = shallowRef<string>('')
const closeAfterReply = shallowRef<boolean>(true)
const note = shallowRef<string>('')
const isBusy = shallowRef<boolean>(false)
const previewIndex = shallowRef<number | null>(null)
const isPreviewOpen = shallowRef<boolean>(false)

const { data: feedback, status, error, refresh } = await useLazyFetch(
  () => `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}`,
  { key: `admin-feedback-${props.feedbackId}` },
)

const previewImage = computed(() => {
  if (previewIndex.value === null) {
    return null
  }

  return feedback.value?.images[previewIndex.value] ?? null
})

watch(() => feedback.value?.adminNote, (value) => {
  note.value = value ?? ''
}, { immediate: true })

watch(isPreviewOpen, (value) => {
  if (!value) {
    previewIndex.value = null
  }
})

function imageUrl(name: string): string {
  return `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}`
    + `/images/${encodeURIComponent(name)}`
}

function describeContext(context: {
  path?: string
  device?: string
  standalone?: boolean
  build?: string
}): string {
  return [
    context.path,
    context.device,
    context.standalone ? 'installed app' : null,
    context.build ? `build ${context.build}` : null,
  ].filter(Boolean).join(' · ')
}

function openImage(index: number) {
  previewIndex.value = index
  isPreviewOpen.value = true
}

function onNavigate(direction: number) {
  const total = feedback.value?.images.length ?? 0

  if (previewIndex.value === null || total === 0) {
    return
  }

  const next = previewIndex.value + direction

  if (next < 0 || next >= total) {
    return
  }

  previewIndex.value = next
}

async function afterChange() {
  await refresh()
  await props.onChanged?.()
}

async function runAction(
  action: () => Promise<unknown>,
  failure: string,
): Promise<boolean> {
  if (isBusy.value) {
    return false
  }

  isBusy.value = true

  try {
    await withAdminStepUp(action)

    return true
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(parsedException.message || failure, parsedException.why)

    return false
  } finally {
    isBusy.value = false
  }
}

async function onReply() {
  const body = replyBody.value.trim()

  if (!body) {
    return
  }

  let emailStatus = 'sent'
  let emailErrorCode: string | null = null
  const done = await runAction(async () => {
    const result = await $fetch(
      `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}/reply`,
      {
        method: 'POST',
        body: { body, close: closeAfterReply.value },
      },
    )

    emailStatus = result.emailStatus
    emailErrorCode = result.emailErrorCode
  }, 'The reply was not saved')

  if (!done) {
    return
  }

  replyBody.value = ''

  if (emailStatus === 'sent') {
    useSuccessMessage('Reply sent')
  } else {
    useErrorMessage(
      'The reply was saved but the email was not sent',
      `${describeFeedbackEmailError(emailErrorCode)} `
      + 'Use Send again under the reply when it can work.',
    )
  }

  await afterChange()
}

async function onResend(replyId: number) {
  let emailStatus = 'sent'
  let emailErrorCode: string | null = null
  const done = await runAction(async () => {
    const result = await $fetch(
      `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}/reply`,
      { method: 'POST', body: { resendReplyId: replyId } },
    )

    emailStatus = result.emailStatus
    emailErrorCode = result.emailErrorCode
  }, 'The reply was not sent')

  if (!done) {
    return
  }

  if (emailStatus === 'sent') {
    useSuccessMessage('Reply sent')
  } else {
    useErrorMessage(
      'The email was not sent again',
      describeFeedbackEmailError(emailErrorCode),
    )
  }

  await afterChange()
}

async function onSaveNote() {
  const done = await runAction(async () => {
    await $fetch(
      `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}/note`,
      { method: 'POST', body: { note: note.value } },
    )
  }, 'The note was not saved')

  if (done) {
    useSuccessMessage('Note saved')
    await afterChange()
  }
}

async function onToggleStatus() {
  const nextStatus = feedback.value?.status === 'open' ? 'closed' : 'open'
  const done = await runAction(async () => {
    await $fetch(
      `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}/status`,
      { method: 'POST', body: { status: nextStatus } },
    )
  }, 'The status was not changed')

  if (done) {
    useSuccessMessage(nextStatus === 'closed' ? 'Closed' : 'Reopened')
    await afterChange()
  }
}

async function onDeleteImages() {
  const done = await runAction(async () => {
    await $fetch(
      `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}`
      + '/images/delete',
      { method: 'POST' },
    )
  }, 'The screenshots were not deleted')

  if (done) {
    useSuccessMessage('Screenshots deleted')
    await afterChange()
  }
}

async function onDelete() {
  const done = await runAction(async () => {
    await $fetch(
      `/api/v1/admin/feedback/${encodeURIComponent(props.feedbackId)}`,
      { method: 'DELETE' },
    )
  }, 'The feedback was not deleted')

  if (done) {
    useSuccessMessage('Feedback deleted')
    await props.onDeleted?.()
  }
}
</script>
