<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-box bg-base-200/60 p-4"
    :data-testid="`organization-connector-tools-panel-${connector.id}`"
  >
    <div
      v-if="isLoading"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <div
      v-else-if="loadError"
      class="grid gap-3 text-sm"
      role="alert"
      data-testid="organization-connector-tools-error"
    >
      <div class="grid gap-1">
        <p class="font-bold wrap-anywhere">{{ loadError.message }}</p>
        <p>{{ [loadError.why, loadError.fix].filter(Boolean).join(' ') }}</p>
      </div>
      <div class="flex flex-wrap gap-3">
        <UiButton
          v-if="loadError.code === 'ORGANIZATION_CONNECTOR_NOT_CONNECTED'"
          :to="signInPath"
          text="Sign in"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          data-testid="organization-connector-tools-sign-in"
        />
        <UiButton
          text="Try again"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop pointer-coarse:min-h-12"
          data-testid="organization-connector-tools-retry"
          @click="load"
        />
      </div>
    </div>
    <p
      v-else-if="!tools.length"
      class="text-sm"
      data-testid="organization-connector-tools-empty"
    >
      This server lists no tools.
    </p>
    <template v-else>
      <p class="text-sm text-base-content/70">
        Allowed leaves the choice to each member. Always ask needs an
        approval before every use. A member can only be stricter. The labels
        are as the server reports them.
      </p>
      <UiToolPermissions
        :groups="groups"
        :is-busy="editor.isPending.value"
        :mode-labels="MODE_LABELS"
        @set-tools="setModes"
        @set-group="(_groupId, _mode, changes) => setModes(changes)"
      >
        <template #tool="{ tool }">
          <p class="text-sm font-medium wrap-anywhere">
            {{ tool.title }}
          </p>
          <p
            v-if="tool.title !== tool.name"
            class="font-mono text-xs break-all text-base-content/70"
          >
            {{ tool.name }}
          </p>
          <p
            v-if="toolsByName.get(tool.name)?.description"
            class="text-xs break-words whitespace-pre-line text-base-content/80"
          >
            {{ toolsByName.get(tool.name)?.description }}
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <ProfileConnectorsToolBadges
              :tool="{
                readOnly: toolsByName.get(tool.name)!.isReadOnly,
                alwaysAsk: toolsByName.get(tool.name)!.isDestructive,
              }"
            />
          </div>
        </template>
      </UiToolPermissions>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <UiButton
          :text="editor.isPending.value ? 'Saving...' : 'Save tools'"
          class="max-sm:btn-block"
          :disabled="editor.isPending.value || !changes.length"
          data-testid="organization-connector-tools-save"
          @click="save"
        />
        <p
          class="text-sm text-base-content/70"
          role="status"
          data-testid="organization-connector-tools-status"
        >
          {{ statusText }}
        </p>
      </div>
    </template>
  </div>
</template>
<script setup lang="ts">
import type {
  OrganizationConnectorItem,
  OrganizationConnectorToolItem,
  OrganizationConnectorToolsPayload,
} from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationToolRule } from '#shared/utils/organization-connectors'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import type {
  ToolPermissionChange,
  ToolPermissionGroup,
} from '~/utils/tool-permissions'
import { parseError } from 'evlog'

const MODE_LABELS: Record<ToolPermissionMode, string> = {
  allow: 'Allowed',
  ask: 'Always ask',
  blocked: 'Off',
}

const MODE_HINTS: Record<ToolPermissionMode, string> = {
  allow: 'Allowed: each member decides',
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

const GROUPS: readonly {
  id: string
  label: string
  description: string
  has: (tool: OrganizationConnectorToolItem) => boolean
}[] = [
  {
    id: 'new',
    label: 'New',
    description: 'Off until you save. The choice shown is a suggestion.',
    has: ({ change }) => change === 'new',
  },
  {
    id: 'changed',
    label: 'Changed by the server',
    description: 'The server changed what these do or ask for, so they are '
      + 'off until you save.',
    has: ({ change }) => change === 'changed',
  },
  {
    id: 'reviewed',
    label: 'Reviewed',
    description: 'Members have these rules now.',
    has: ({ change }) => change === 'none',
  },
]

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
}>()

const tools = shallowRef<OrganizationConnectorToolItem[]>([])
const draft = shallowRef<ReadonlyMap<string, OrganizationToolRule>>(new Map())
const isLoading = shallowRef<boolean>(true)
const loadError = shallowRef<{
  message: string
  code?: string
  why?: string
  fix?: string
} | null>(null)

const signInPath = computed<string>(() => {
  return buildConnectorSignInPath(props.connector.id, {
    returnTo: `/organizations/${props.organization.slug}/connectors`,
    spaceId: props.organization.id,
  })
})

const toolsByName = computed(() => {
  return new Map(tools.value.map(tool => [tool.name, tool]))
})

function getRule(tool: OrganizationConnectorToolItem): OrganizationToolRule {
  return draft.value.get(tool.name)
    ?? (tool.change === 'none' ? tool.rule : tool.suggestedRule)
}

const groups = computed<ToolPermissionGroup[]>(() => {
  return GROUPS.map(({ id, label, description, has }) => {
    return {
      id,
      label,
      description,
      tools: tools.value.filter(has).map((tool) => {
        return {
          name: tool.name,
          title: tool.title || tool.name,
          mode: RULE_MODES[getRule(tool)],
          modes: ALL_MODES,
          modeHints: MODE_HINTS,
        }
      }),
    }
  })
})

/** A new or changed tool is a change even when its suggestion stays. */
const changes = computed(() => {
  return tools.value.flatMap((tool) => {
    const rule = getRule(tool)

    return tool.change === 'none' && tool.rule === rule
      ? []
      : [{ name: tool.name, definitionHash: tool.definitionHash, rule }]
  })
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

async function load() {
  isLoading.value = true
  loadError.value = null

  try {
    const payload = await $fetch<OrganizationConnectorToolsPayload>(
      `${props.editor.path}/${props.connector.id}/tools/list` as string,
      { method: 'POST' },
    )

    tools.value = payload.tools
    draft.value = new Map()
  } catch (exception) {
    const { message, code, why, fix } = parseError(exception)

    loadError.value = {
      message: message || 'The tools did not load',
      code,
      why,
      fix,
    }
  } finally {
    isLoading.value = false
  }
}

async function save() {
  const saved = changes.value
  const isSaved = await props.editor.change(
    `/${props.connector.id}/tools`,
    'PUT',
    'The tools were not saved',
    { tools: saved },
  )

  if (!isSaved) {
    return
  }

  const rules = new Map(saved.map(({ name, rule }) => [name, rule]))

  tools.value = tools.value.map((tool) => {
    const rule = rules.get(tool.name)

    return rule ? { ...tool, rule, change: 'none' as const } : tool
  })
  draft.value = new Map()
  useSuccessMessage(`The tools of ${props.connector.title} are saved`)
}

onMounted(load)
</script>
