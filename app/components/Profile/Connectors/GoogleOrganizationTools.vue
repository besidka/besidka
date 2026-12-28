<template>
  <section
    class="grid gap-3"
    aria-labelledby="google-organization-tools-heading"
    data-testid="google-organization-tools"
  >
    <h3
      id="google-organization-tools-heading"
      class="text-sm font-semibold"
    >
      Tools
    </h3>
    <p class="text-xs text-base-content/70">
      Besidka asks before a Google tool runs. Always allow does not work here,
      because {{ organization.organizationName }} sets these rules. A tool you
      blocked in your personal space stays blocked here too.
    </p>
    <section
      v-for="group in groups"
      :key="group.label"
      class="rounded-box border border-base-content/10"
      :aria-label="`${group.label} tools`"
      :data-testid="`google-organization-tools-${group.id}`"
    >
      <p class="px-4 py-3 text-sm font-bold">
        {{ group.label }}
      </p>
      <ul class="grid grid-cols-1">
        <li
          v-for="tool in group.tools"
          :key="tool.name"
          class="flex items-start justify-between gap-3 border-t border-base-content/10 px-4 py-3"
          data-testid="google-organization-tool"
        >
          <span class="min-w-0 wrap-anywhere text-sm leading-snug">
            {{ tool.title }}
          </span>
          <span class="badge badge-soft badge-sm shrink-0">
            {{ tool.ruleLabel }}
          </span>
        </li>
      </ul>
    </section>
    <p
      v-if="service === 'drive'"
      class="text-xs text-base-content/70"
      data-testid="google-organization-drive-limit"
    >
      {{ ORGANIZATION_GOOGLE_DRIVE_LIMIT }}
    </p>
  </section>
</template>

<script setup lang="ts">
import type { MemberOrganizationGoogle } from '#shared/types/organization-google.d'
import type {
  GoogleService,
  GoogleToolCatalogEntry,
} from '#shared/utils/google-tool-catalog'
import {
  GOOGLE_TOOL_APPROVAL_LABELS,
  getGoogleToolApprovalLabel,
} from '#shared/utils/google-tool-catalog'
import {
  ORGANIZATION_GOOGLE_DRIVE_LIMIT,
  ORGANIZATION_GOOGLE_TOOLS,
  getOrganizationGoogleToolRule,
} from '#shared/utils/organization-google'

const props = defineProps<{
  organization: MemberOrganizationGoogle
  service: GoogleService
}>()

const TOOL_KINDS = [
  { id: 'read', label: 'Read' },
  { id: 'write', label: 'Write' },
] as const

function getRuleLabel(tool: GoogleToolCatalogEntry): string {
  const rule = getOrganizationGoogleToolRule(props.organization, tool.name)

  if (rule === 'off') {
    return 'Off'
  }

  return rule === 'ask'
    ? GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime
    : getGoogleToolApprovalLabel(tool)
}

const groups = computed(() => {
  return TOOL_KINDS.map(({ id, label }) => {
    return {
      id,
      label,
      tools: ORGANIZATION_GOOGLE_TOOLS.filter((tool) => {
        return tool.service === props.service && tool.kind === id
      }).map((tool) => {
        return {
          name: tool.name,
          title: tool.title,
          ruleLabel: getRuleLabel(tool),
        }
      }),
    }
  }).filter(({ tools }) => tools.length > 0)
})
</script>
