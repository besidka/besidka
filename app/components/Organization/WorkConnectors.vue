<template>
  <section
    class="grid grid-cols-[minmax(0,1fr)] gap-1"
    aria-labelledby="organization-work-connectors-title"
    data-testid="organization-work-connectors"
  >
    <h3
      id="organization-work-connectors-title"
      class="text-sm font-bold"
    >
      Tested with Besidka
    </h3>
    <ul class="grid divide-y divide-base-300">
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="grid grid-cols-[minmax(0,1fr)] gap-2 py-3"
        :data-testid="`organization-work-connector-${entry.id}`"
      >
        <div class="flex items-center gap-3">
          <ProfileConnectorsAvatar
            :title="entry.title"
            :preset-id="entry.presetId"
            size="lg"
          />
          <span class="grid min-w-0 grow">
            <span class="font-medium wrap-anywhere">{{ entry.title }}</span>
            <span class="text-xs wrap-anywhere text-base-content/70">
              Each person {{ entry.signIn }}.{{ entry.canShareAccount
                ? ' One shared account is possible.'
                : '' }}
            </span>
          </span>
          <UiButton
            :text="isAdded(entry) ? 'Added' : 'Add'"
            size="sm"
            normal-case
            class="hitslop shrink-0"
            :aria-label="`Add ${entry.title}`"
            :disabled="isBusy || isAdded(entry)"
            :data-testid="`organization-work-connector-add-${entry.id}`"
            @click="emit('pick', entry)"
          />
        </div>
        <details
          v-if="entry.steps.length"
          class="rounded-box border border-base-content/10 text-sm"
        >
          <summary class="cursor-pointer px-3 py-2 pointer-coarse:py-3.5">
            What to prepare
          </summary>
          <ol class="grid list-decimal gap-2 ps-8 pe-3 pb-3">
            <li
              v-for="step in entry.steps"
              :key="step.text"
              class="wrap-anywhere"
            >
              {{ step.text }}
              <NuxtLink
                v-if="step.link"
                :to="step.link.url"
                target="_blank"
                rel="noopener noreferrer"
                class="link"
              >{{ step.link.text }}</NuxtLink>
            </li>
          </ol>
        </details>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import type { WorkConnector } from '~~/config/connectors-catalog'

const props = defineProps<{
  entries: readonly WorkConnector[]
  addedPresetIds: ReadonlySet<string>
  addedHosts: ReadonlySet<string>
  isBusy: boolean
}>()

const emit = defineEmits<{
  pick: [entry: WorkConnector]
}>()

/** A company can have several servers of its own, so those stay open. */
function isAdded({ presetId, url }: WorkConnector): boolean {
  return presetId
    ? props.addedPresetIds.has(presetId)
    : url !== null && props.addedHosts.has(new URL(url).host)
}
</script>
