<template>
  <div
    v-if="outcome && chipState"
    class="flex flex-wrap items-center gap-2"
  >
    <span
      class="badge badge-sm badge-ghost gap-1 text-base-content/70"
      :data-outcome="outcome"
      :data-searched="chipState.searched"
      data-testid="auto-web-search-chip"
    >
      <Icon
        :name="chipState.icon"
        size="12"
        class="shrink-0"
      />
      <span>{{ chipState.label }}</span>
    </span>
    <span
      v-if="canAnswer"
      class="-my-1 flex items-center gap-1 text-xs text-base-content/70"
      data-testid="auto-web-search-feedback"
    >
      <span>Was skipping the search right?</span>
      <button
        v-tooltip="'Yes, no search was needed'"
        type="button"
        class="btn btn-xs btn-square hitslop"
        :class="verdict === 'fine'
          ? 'btn-soft btn-success btn-soft-selected'
          : 'btn-ghost text-base-content/70'"
        :aria-pressed="verdict === 'fine'"
        aria-label="Yes, no search was needed"
        data-testid="auto-web-search-feedback-right"
        @click="answer(message.id, 'fine')"
      >
        <Icon
          name="lucide:thumbs-up"
          size="12"
        />
      </button>
      <button
        v-tooltip="'No, it should have searched'"
        type="button"
        class="btn btn-xs btn-square hitslop pointer-coarse:ml-5"
        :class="verdict === 'should-search'
          ? 'btn-soft btn-error btn-soft-selected'
          : 'btn-ghost text-base-content/70'"
        :aria-pressed="verdict === 'should-search'"
        aria-label="No, it should have searched"
        data-testid="auto-web-search-feedback-missed"
        @click="answer(message.id, 'should-search')"
      >
        <Icon
          name="lucide:thumbs-down"
          size="12"
        />
      </button>
    </span>
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import {
  canObserveWebSearch,
  didMessageSearchTheWeb,
  getAutoWebSearchChipState,
  isAutoWebSearchOutcome,
} from '#shared/utils/auto-web-search'
import type {
  AutoWebSearchChipState,
  AutoWebSearchOutcome,
} from '#shared/utils/auto-web-search'
import { getMessageMetadata } from '#shared/utils/message-metadata'

const props = defineProps<{
  message: UIMessage
}>()

const route = useRoute()
const chatSlug = computed<string>(() => {
  const params = route.params as Record<string, unknown>

  return typeof params.slug === 'string' ? params.slug : ''
})
const { verdicts, load, answer } = useAutoWebSearchFeedback(chatSlug.value)
const feedbackFeature = useFeature('auto-web-search.feedback')

const usage = computed(() => {
  return getMessageMetadata(props.message).usage
})

const outcome = computed<AutoWebSearchOutcome | null>(() => {
  const value = usage.value?.autoWebSearch

  return isAutoWebSearchOutcome(value) ? value : null
})

const chipState = computed<AutoWebSearchChipState | null>(() => {
  if (!outcome.value) {
    return null
  }

  return getAutoWebSearchChipState(outcome.value, {
    didSearch: didMessageSearchTheWeb(
      props.message.parts,
      usage.value?.searchUnits,
    ),
    canObserve: canObserveWebSearch(usage.value?.provider),
  })
})

const canAnswer = computed<boolean>(() => {
  return feedbackFeature.value.enabled
    && !!chatSlug.value
    && chipState.value?.searched === 'false'
})

const verdict = computed(() => {
  return verdicts.value[props.message.id]
})

watch(canAnswer, async (isAnswerable) => {
  if (isAnswerable) {
    await load()
  }
}, { immediate: true })
</script>
