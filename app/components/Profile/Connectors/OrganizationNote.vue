<template>
  <div
    class="alert alert-info alert-soft items-start"
    role="note"
    data-testid="connectors-organization-note"
  >
    <Icon
      name="lucide:building-2"
      size="18"
      class="mt-0.5 shrink-0"
      aria-hidden="true"
    />
    <div class="grid min-w-0 gap-2 text-sm">
      <p class="wrap-anywhere">
        {{ ruleText }}
      </p>
      <ul
        v-if="notice.rule === 'listed' && notice.listed.length"
        class="grid list-inside list-disc gap-1"
        :aria-label="`Connectors from ${notice.organizationName}`"
        data-testid="connectors-organization-listed"
      >
        <li
          v-for="connector in notice.listed"
          :key="`${connector.title} ${connector.host}`"
          class="wrap-anywhere"
        >
          {{ connector.title }} ({{ connector.host }})
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { OrganizationConnectorNotice } from '#shared/types/organization-connectors.d'

const props = defineProps<{
  notice: OrganizationConnectorNotice
}>()

const ruleText = computed<string>(() => {
  const { organizationName, rule, listed } = props.notice

  if (rule === 'open') {
    return `In ${organizationName} you can use your connectors, except the `
      + 'ones it does not allow. Your personal space has no such rules.'
  }

  return listed.length
    ? `In ${organizationName} only the connectors on its list work. Add and `
    + 'connect one yourself to use it here. Your personal space has no such '
    + 'rules.'
    : `${organizationName} has no connector on its list that you can use, so `
      + 'connectors work only in your personal space.'
})
</script>
