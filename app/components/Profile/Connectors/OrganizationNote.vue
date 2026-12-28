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
    <p class="min-w-0 text-sm wrap-anywhere">
      {{ ruleText }}
    </p>
  </div>
</template>

<script setup lang="ts">
import type { OrganizationConnectorNotice } from '#shared/types/organization-connectors.d'

const props = defineProps<{
  notice: OrganizationConnectorNotice
  /** Google works here too. It is never on the list of connectors. */
  hasGoogle?: boolean
}>()

const signInText = computed<string>(() => {
  const { listed } = props.notice

  if (listed.every(({ isShared }) => !isShared)) {
    return 'Sign in to each with your own account.'
  }

  return listed.every(({ isShared }) => isShared)
    ? 'They use the account of your organization, so you do not sign in.'
    : 'Some use the account of your organization. Sign in to the others with '
      + 'your own account.'
})

const ruleText = computed<string>(() => {
  const { organizationName, rule, listed } = props.notice

  if (rule === 'open') {
    return `In ${organizationName} you can use your connectors, except the `
      + 'ones it does not allow. Your personal space has no such rules.'
  }

  if (listed.length) {
    return `In ${organizationName} only its connectors work. `
      + `${signInText.value} Your personal space has no such rules.`
  }

  return props.hasGoogle
    ? `In ${organizationName} you can use Google and no other connector. `
    + 'Your personal space has no such rules.'
    : `${organizationName} has no connector on its list that you can use, so `
      + 'connectors work only in your personal space.'
})
</script>
