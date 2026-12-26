<template>
  <div
    class="grid gap-3"
    data-testid="labs-background-cost-limit"
  >
    <div class="grid min-w-0 gap-1">
      <span
        :id="`${groupId}-title`"
        class="break-words text-sm font-bold leading-snug"
      >
        Cost limit in the background
      </span>
      <span
        :id="`${groupId}-description`"
        class="text-xs text-base-content/60"
      >
        What one task may spend on your API key after you close the chat. Then
        it stops and waits for you. The step that runs at that moment still
        ends, so the final cost can be a little higher.
      </span>
    </div>
    <div
      role="radiogroup"
      :aria-labelledby="`${groupId}-title`"
      :aria-describedby="`${groupId}-description`"
      class="tabs tabs-box tabs-sm w-full flex-nowrap"
    >
      <label
        v-for="limit in BACKGROUND_COST_LIMITS_USD"
        :key="limit"
        class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
      >
        <input
          type="radio"
          :name="`${groupId}-limit`"
          :aria-label="formatBackgroundCostLimit(limit)"
          :value="limit"
          :checked="backgroundTasks.costLimitUsd === limit"
          :disabled="!isSettingsLoaded || isSaving"
          :data-testid="`labs-background-cost-limit-${limit}`"
          @change="save(limit)"
        >
        {{ formatBackgroundCostLimit(limit) }}
      </label>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { BackgroundCostLimitUsd } from '#shared/types/background-tasks.d'
import {
  BACKGROUND_COST_LIMITS_USD,
  formatBackgroundCostLimit,
} from '#shared/utils/background-tasks'

const groupId = useId()
const {
  backgroundTasks,
  isSettingsLoaded,
  setBackgroundCostLimit,
  settingsError,
} = useUserSetting()
const isSaving = shallowRef<boolean>(false)

async function save(limit: BackgroundCostLimitUsd) {
  isSaving.value = true

  try {
    if (!await setBackgroundCostLimit(limit)) {
      useErrorMessage(settingsError.value || 'Failed to save the cost limit')
    }
  } finally {
    isSaving.value = false
  }
}
</script>
