<template>
  <div class="grid gap-6">
    <AdminFeedbackStats :refresh-key="statsRefreshKey" />

    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="grid w-full grid-cols-2 gap-3 sm:w-auto sm:grid-cols-5">
        <label class="grid gap-1">
          <span class="text-sm font-medium">Status</span>
          <select
            v-model="statusFilter"
            class="select w-full"
            data-testid="admin-feedback-status-filter"
          >
            <option value="open">
              Open
            </option>
            <option value="closed">
              Closed
            </option>
            <option value="all">
              All
            </option>
          </select>
        </label>
        <label class="grid gap-1">
          <span class="text-sm font-medium">Rating</span>
          <select
            v-model="ratingFilter"
            class="select w-full"
            data-testid="admin-feedback-rating-filter"
          >
            <option value="any">
              Any
            </option>
            <option
              v-for="rating in [5, 4, 3, 2, 1]"
              :key="rating"
              :value="String(rating)"
            >
              {{ rating }} {{ rating === 1 ? 'star' : 'stars' }}
            </option>
            <option value="none">
              No rating
            </option>
          </select>
        </label>
        <label class="grid gap-1">
          <span class="text-sm font-medium">Has</span>
          <select
            v-model="hasFilter"
            class="select w-full"
            data-testid="admin-feedback-has-filter"
          >
            <option value="any">
              Anything
            </option>
            <option value="message">
              A message
            </option>
            <option value="images">
              Screenshots
            </option>
          </select>
        </label>
        <label class="grid gap-1">
          <span class="text-sm font-medium">Channel</span>
          <select
            v-model="channelFilter"
            class="select w-full"
            data-testid="admin-feedback-channel-filter"
          >
            <option value="any">
              Any
            </option>
            <option
              v-for="channel in FEEDBACK_CHANNELS"
              :key="channel"
              :value="channel"
            >
              {{ FEEDBACK_CHANNEL_LABELS[channel] }}
            </option>
          </select>
        </label>
        <label class="grid gap-1">
          <span class="text-sm font-medium">Sort</span>
          <select
            v-model="sortOrder"
            class="select w-full"
            data-testid="admin-feedback-sort"
          >
            <option value="newest">
              Newest
            </option>
            <option value="oldest">
              Oldest
            </option>
            <option value="lowest">
              Lowest rating
            </option>
          </select>
        </label>
      </div>
      <p
        v-if="data"
        class="text-sm text-base-content/70"
        data-testid="admin-feedback-total"
      >
        {{ data.total }} {{ data.total === 1 ? 'item' : 'items' }}
      </p>
    </div>

    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div
        v-for="index in 3"
        :key="index"
        class="skeleton skeleton--default h-20 w-full"
      />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-feedback-error"
    >
      <span>The feedback did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        @click="refresh()"
      />
    </div>
    <p
      v-else-if="!data.items.length"
      class="text-sm text-base-content/70"
      data-testid="admin-feedback-empty"
    >
      No feedback.
    </p>
    <ul
      v-else
      class="grid gap-3"
      data-testid="admin-feedback-list"
    >
      <li
        v-for="item in data.items"
        :key="item.id"
      >
        <button
          type="button"
          class="bubble rounded-box grid w-full gap-1 p-4 text-left hover:bg-base-200/60 focus-visible:outline-2 focus-visible:outline-primary"
          :data-testid="`admin-feedback-row-${item.id}`"
          @click="openFeedback(item.id)"
        >
          <span class="flex flex-wrap items-center gap-1.5 text-sm">
            <span
              v-if="item.rating !== null"
              class="badge badge-soft badge-sm"
              :class="{ 'badge-error': isLowFeedbackStars(item.rating) }"
              data-testid="admin-feedback-row-rating"
            >
              <Icon
                name="lucide:star"
                size="12"
                aria-hidden="true"
              />
              {{ formatFeedbackStars(item.rating) }}
            </span>
            <span class="badge badge-soft badge-sm">
              {{ item.channelLabel }}
            </span>
            <span class="badge badge-soft badge-sm">
              {{ FEEDBACK_STATUS_LABELS[item.status] }}
            </span>
            <span
              v-if="item.imageCount > 0"
              class="badge badge-soft badge-sm"
            >
              <Icon
                name="lucide:paperclip"
                size="12"
                aria-hidden="true"
              />
              {{ item.imageCount }}
              <span class="sr-only">
                {{ item.imageCount === 1 ? 'screenshot' : 'screenshots' }}
              </span>
            </span>
            <span
              v-if="item.replyCount > 0"
              class="badge badge-soft badge-sm"
            >
              Replied
            </span>
            <span class="ml-auto text-xs text-base-content/70">
              <UiLocalDate
                :value="item.createdAt"
                with-time
              />
            </span>
          </span>
          <span
            v-if="item.name"
            class="font-medium break-words"
          >
            {{ item.name }}
          </span>
          <span class="text-xs break-all text-base-content/70">
            {{ describeFeedbackAccount(item) }}
          </span>
          <span
            v-if="item.messagePreview"
            class="line-clamp-2 text-sm break-words text-base-content/80"
          >
            {{ item.messagePreview }}
          </span>
          <span
            v-else
            class="text-sm text-base-content/60"
          >
            Rating only
          </span>
        </button>
      </li>
    </ul>

    <div
      v-if="data && data.total > PAGE_SIZE"
      class="flex items-center justify-center gap-3"
    >
      <button
        type="button"
        class="btn btn-sm hitslop"
        :disabled="offset === 0"
        @click="offset = Math.max(0, offset - PAGE_SIZE)"
      >
        Previous
      </button>
      <span class="text-sm text-base-content/70">
        {{ offset + 1 }}–{{ Math.min(offset + PAGE_SIZE, data.total) }}
      </span>
      <button
        type="button"
        class="btn btn-sm hitslop"
        :disabled="offset + PAGE_SIZE >= data.total"
        @click="offset += PAGE_SIZE"
      >
        Next
      </button>
    </div>

    <p class="text-xs text-base-content/70">
      Screenshots are deleted 90 days after closing or 12 months after
      sending. Closed feedback is deleted 12 months after closing. Ratings and
      their history stay while the account exists.
    </p>
  </div>
</template>

<script setup lang="ts">
import {
  FEEDBACK_CHANNEL_LABELS,
  FEEDBACK_CHANNELS,
} from '#shared/utils/feedback'
import type { FeedbackChannel } from '#shared/utils/feedback'
import {
  FEEDBACK_STATUS_LABELS,
  describeFeedbackAccount,
  formatFeedbackStars,
  isLowFeedbackStars,
} from '~/utils/admin-feedback'
import { LazyAdminFeedbackDetail } from '#components'

definePageMeta({
  layout: 'admin',
  middleware: ['admin'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Feedback · Admin',
  robots: 'noindex, nofollow',
})

const PAGE_SIZE = 20

const route = useRoute()
const sidePanel = useSidePanel()
const statusFilter = shallowRef<'open' | 'closed' | 'all'>('open')
const ratingFilter = shallowRef<string>('any')
const hasFilter = shallowRef<'any' | 'message' | 'images'>('any')
const channelFilter = shallowRef<FeedbackChannel | 'any'>('any')
const sortOrder = shallowRef<'newest' | 'oldest' | 'lowest'>('newest')
const offset = shallowRef<number>(0)
const statsRefreshKey = shallowRef<number>(0)

const feedbackQuery = computed(() => {
  return {
    status: statusFilter.value,
    rating: ratingFilter.value as 'any' | 'none' | '1' | '2' | '3' | '4' | '5',
    has: hasFilter.value,
    channel: channelFilter.value,
    sort: sortOrder.value,
    offset: offset.value,
    limit: PAGE_SIZE,
  }
})

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/feedback',
  { query: feedbackQuery },
)

watch([statusFilter, ratingFilter, hasFilter, channelFilter, sortOrder], () => {
  offset.value = 0
})

async function onChanged() {
  statsRefreshKey.value += 1
  await refresh()
}

function openFeedback(id: string) {
  sidePanel.open({
    viewKey: `admin-feedback:${id}`,
    title: `Feedback ${id}`,
    mode: 'detail',
    component: LazyAdminFeedbackDetail,
    props: {
      feedbackId: id,
      onChanged,
      onDeleted: async () => {
        sidePanel.close()
        await onChanged()
      },
    },
  })
}

onMounted(() => {
  const requested = route.query.id

  if (typeof requested === 'string' && /^fb_\w{1,40}$/.test(requested)) {
    openFeedback(requested)
  }
})

onBeforeUnmount(() => {
  if (sidePanel.viewKey.value?.startsWith('admin-feedback:')) {
    sidePanel.close()
  }
})
</script>
