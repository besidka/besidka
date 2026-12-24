<template>
  <div
    data-testid="reasoning-google-step"
    class="my-2.5 min-w-0 flex-1"
  >
    <div class="flex min-w-0 items-center gap-1.5 text-xs">
      <ChatReasoningStepIcon
        :icon="icon ?? null"
        class="shrink-0"
      />
      <span
        data-testid="reasoning-google-step-title"
        class="min-w-0 break-words"
        :class="
          pending
            ? 'skeleton skeleton-text reasoning-main-title-skeleton'
            : undefined
        "
      >
        {{ title }}{{ pending ? '…' : '' }}
      </span>
    </div>
    <ul
      v-if="data.state === 'done' && data.references.length > 0"
      data-testid="reasoning-google-step-references"
      class="
        mt-1.5 flex flex-col gap-1 pl-5
        pointer-coarse:mt-0 pointer-coarse:gap-0
      "
    >
      <li
        v-for="reference in data.references"
        :key="reference.id"
        class="flex min-w-0 items-baseline gap-2 text-xs"
        data-testid="reasoning-google-step-reference"
      >
        <span
          v-tooltip="reference.title || undefined"
          class="min-w-0 truncate text-base-content/70"
        >
          {{ describeGoogleStepReference(reference).text }}
        </span>
        <a
          v-if="reference.link"
          :href="reference.link"
          target="_blank"
          rel="noopener noreferrer"
          class="
            link link-hover shrink-0
            pointer-coarse:min-h-12 pointer-coarse:content-center
          "
          :aria-label="describeGoogleStepReference(reference).linkLabel"
          data-testid="reasoning-google-step-link"
        >
          {{ describeGoogleStepReference(reference).linkText }}
        </a>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { GoogleStepData } from '~/types/google-step.d'
import type { ReasoningStepIcon } from '~/utils/reasoning-step-icons'

defineProps<{
  data: GoogleStepData
  title: string
  pending: boolean
  icon?: ReasoningStepIcon | null
}>()
</script>
