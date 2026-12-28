<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-box bg-base-200/60 p-4"
    :data-testid="`organization-google-tools-panel-${service}`"
  >
    <p class="text-sm text-base-content/70">
      Allowed follows the normal rules of Besidka: the member approves each
      change, and a read at least once in a chat. Always ask needs an approval
      before every use. Always allow never works in an organization.
    </p>
    <UiToolPermissions
      :groups="groups"
      :is-busy="isDisabled"
      :mode-labels="MODE_LABELS"
      @set-tools="setModes"
      @set-group="(_groupId, _mode, modeChanges) => setModes(modeChanges)"
    />
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <UiButton
        :text="editor.isPending.value ? 'Saving...' : 'Save tools'"
        class="max-sm:btn-block"
        :disabled="isDisabled || !changes.length"
        data-testid="organization-google-tools-save"
        @click="save"
      />
      <p
        class="text-sm text-base-content/70"
        role="status"
        data-testid="organization-google-tools-status"
      >
        {{ statusText }}
      </p>
    </div>
  </div>
</template>
<script setup lang="ts">
import type { OrganizationGoogleClientItem } from '#shared/types/organization-google.d'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type { OrganizationToolRule } from '#shared/utils/organization-connectors'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import type { OrganizationGoogleEditor } from '~/composables/organization-google'
import type {
  ToolPermissionChange,
  ToolPermissionGroup,
} from '~/utils/tool-permissions'
import {
  ORGANIZATION_GOOGLE_SERVICE_TITLES,
  ORGANIZATION_GOOGLE_TOOLS,
} from '#shared/utils/organization-google'

const MODE_LABELS: Record<ToolPermissionMode, string> = {
  allow: 'Allowed',
  ask: 'Always ask',
  blocked: 'Off',
}

const MODE_HINTS: Record<ToolPermissionMode, string> = {
  allow: 'Allowed: the normal rules of Besidka',
  ask: 'Always ask: needs an approval before every use',
  blocked: 'Off: never offered to the model',
}

const ALL_MODES: readonly ToolPermissionMode[] = ['blocked', 'ask', 'allow']

const RULE_MODES: Record<OrganizationToolRule, ToolPermissionMode> = {
  allow: 'allow',
  ask: 'ask',
  off: 'blocked',
}

const MODE_RULES: Record<ToolPermissionMode, OrganizationToolRule> = {
  allow: 'allow',
  ask: 'ask',
  blocked: 'off',
}

const GROUPS = [
  { id: 'read', label: 'Read' },
  { id: 'write', label: 'Write' },
] as const

const props = defineProps<{
  service: GoogleService
  client: OrganizationGoogleClientItem
  editor: OrganizationGoogleEditor
  isLocked: boolean
}>()

const draft = shallowRef<ReadonlyMap<string, OrganizationToolRule>>(new Map())

const tools = computed(() => {
  return ORGANIZATION_GOOGLE_TOOLS.filter(({ service }) => {
    return service === props.service
  })
})

const isDisabled = computed<boolean>(() => {
  return props.isLocked || props.editor.isPending.value
})

function getSavedRule(name: string): OrganizationToolRule {
  return props.client.toolRules[name] ?? 'allow'
}

const groups = computed<ToolPermissionGroup[]>(() => {
  return GROUPS.map(({ id, label }) => {
    return {
      id,
      label,
      tools: tools.value.filter(({ kind }) => kind === id).map((tool) => {
        const rule = draft.value.get(tool.name) ?? getSavedRule(tool.name)

        return {
          name: tool.name,
          title: tool.title,
          mode: RULE_MODES[rule],
          modes: ALL_MODES,
          modeHints: MODE_HINTS,
        }
      }),
    }
  })
})

const changes = computed(() => {
  return [...draft.value]
    .filter(([name, rule]) => getSavedRule(name) !== rule)
    .map(([name, rule]) => ({ name, rule }))
})

const statusText = computed<string>(() => {
  const count = changes.value.length

  if (!count) {
    return 'Everything is saved.'
  }

  return `${count} ${count === 1 ? 'tool is' : 'tools are'} not saved yet.`
})

function setModes(modeChanges: ToolPermissionChange[]) {
  draft.value = new Map([
    ...draft.value,
    ...modeChanges.map(({ name, mode }) => {
      return [name, MODE_RULES[mode]] as const
    }),
  ])
}

async function save() {
  const isSaved = await props.editor.change(
    `/services/${props.service}/tools`,
    'PUT',
    'The tools were not saved',
    { tools: changes.value },
  )

  if (!isSaved) {
    return
  }

  draft.value = new Map()
  useSuccessMessage(
    `The tools of ${ORGANIZATION_GOOGLE_SERVICE_TITLES[props.service]} `
    + 'are saved',
  )
}
</script>
