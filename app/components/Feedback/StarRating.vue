<template>
  <fieldset
    class="fieldset"
    :aria-describedby="describedBy"
    :aria-invalid="error ? 'true' : undefined"
  >
    <legend class="fieldset-legend">
      Your rating (optional)
    </legend>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-3">
      <div
        class="rating rounded-box has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-base-content"
        data-testid="feedback-rating"
      >
        <input
          v-model="model"
          type="radio"
          class="rating-hidden focus-visible:outline-none"
          :name="groupName"
          :value="null"
          aria-label="No rating"
          data-testid="feedback-rating-none"
        >
        <input
          v-for="star in STARS"
          :key="star"
          v-model="model"
          type="radio"
          class="mask mask-star-2 size-12 bg-base-content/45 opacity-100 checked:bg-amber-700 has-[~:checked]:bg-amber-700 dark:checked:bg-amber-500 dark:has-[~:checked]:bg-amber-500"
          :class="{ 'js-feedback-first-star': star === 1 }"
          :name="groupName"
          :value="star"
          :aria-label="starLabel(star)"
          :data-testid="`feedback-rating-${star}`"
        >
      </div>
      <span
        class="text-sm text-base-content/70"
        aria-live="polite"
        data-testid="feedback-rating-label"
      >
        {{ model === null ? 'No rating' : formatFeedbackRating(model) }}
      </span>
      <button
        v-if="model !== null"
        type="button"
        class="btn btn-ghost btn-xs hitslop"
        data-testid="feedback-rating-clear"
        @click="model = null"
      >
        Clear
      </button>
    </div>
    <p
      v-if="error"
      :id="errorId"
      class="text-error text-xs"
      data-testid="feedback-rating-error"
    >
      {{ error }}
    </p>
  </fieldset>
</template>

<script setup lang="ts">
import {
  FEEDBACK_STAR_LABELS,
  formatFeedbackRating,
} from '#shared/utils/feedback'

const props = defineProps<{
  error?: string
  errorId?: string
}>()

const model = defineModel<number | null>({ required: true })

const STARS = [1, 2, 3, 4, 5] as const

const groupName = `feedback-rating-${useId()}`

const describedBy = computed<string | undefined>(() => {
  return props.error && props.errorId ? props.errorId : undefined
})

function starLabel(star: number): string {
  return `${star} ${star === 1 ? 'star' : 'stars'}: ${
    FEEDBACK_STAR_LABELS[star]
  }`
}
</script>
