<template>
  <div
    class="grid grid-cols-1 gap-6 py-4"
    data-testid="chat-tool-permissions"
  >
    <p class="text-sm text-base-content/70">
      {{ CHAT_TOOL_PERMISSIONS_INTRO }}
    </p>
    <UiSidePanelSkeleton
      v-if="isLoading"
      :lines="3"
    />
    <div
      v-else-if="loadErrorMessage"
      class="alert alert-error alert-soft"
      role="alert"
      data-testid="chat-tool-permissions-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>{{ loadErrorMessage }}</span>
      <button
        type="button"
        class="btn btn-sm hitslop"
        data-testid="chat-tool-permissions-retry"
        @click="retry"
      >
        Retry
      </button>
    </div>
    <UiToolPermissions
      v-else
      :groups="groups"
      :is-busy="isBusy"
      @set-tools="onSetTools"
      @set-group="onSetGroup"
      @retry-group="retryGroup"
    >
      <template #tool="{ tool }">
        <span class="break-words text-sm leading-snug">
          {{ tool.title }}
        </span>
        <span
          v-if="toolDescriptions[tool.name]"
          class="text-xs text-base-content/60"
          data-testid="chat-tool-permissions-tool-description"
        >
          {{ toolDescriptions[tool.name] }}
        </span>
      </template>
    </UiToolPermissions>
    <section
      v-if="links.length"
      class="grid gap-3"
      :aria-labelledby="moreHeadingId"
      data-testid="chat-tool-permissions-more"
    >
      <h3
        :id="moreHeadingId"
        class="font-medium"
      >
        More tools
      </h3>
      <ul class="grid grid-cols-1 gap-3">
        <li
          v-for="link in links"
          :key="link.id"
          class="rounded-box border border-base-content/10"
          :data-testid="`chat-tool-permissions-link-${link.id}`"
        >
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-3 rounded-box p-3 text-left hover:bg-base-content/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            :data-testid="`chat-tool-permissions-link-${link.id}-open`"
            @click="link.run()"
          >
            <Icon
              :name="link.icon"
              size="18"
              class="shrink-0 text-base-content/70"
              aria-hidden="true"
            />
            <span class="grid min-w-0 flex-1 gap-1">
              <span class="break-words text-sm font-bold leading-snug">
                {{ link.title }}
              </span>
              <span class="text-xs text-base-content/60">
                {{ link.description }}
              </span>
            </span>
            <Icon
              name="lucide:chevron-right"
              size="16"
              class="shrink-0 text-base-content/60"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
    </section>
    <p
      class="text-xs text-base-content/60"
      data-testid="chat-tool-permissions-fixed-rules"
    >
      {{ CHAT_TOOL_PERMISSIONS_FIXED_RULES }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import {
  DOCUMENT_ALWAYS_ALLOW_WARNING,
  getDocumentPermissionDescription,
  isDocumentPermissionName,
  isDocumentWritePermission,
} from '#shared/utils/document-tool-permissions'
import {
  MEMORY_ALWAYS_ALLOW_TOOL_NAME,
  MEMORY_TOOL_ALWAYS_ALLOW_WARNING,
  MEMORY_TOOL_PERMISSION_DESCRIPTIONS,
  getAllowedMemoryToolModes,
  isMemoryPermissionToolName,
  isMemoryToolModeAllowed,
} from '#shared/utils/memory-tool-permissions'
import {
  RUN_CODE_REQUEST_MODE_DESCRIPTIONS,
  RUN_CODE_REQUEST_TITLE,
  RUN_CODE_REQUEST_TOOL_NAME,
} from '#shared/utils/run-code-request'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import {
  WEB_SEARCH_PRIVATE_READ_ALWAYS_ALLOW_WARNING,
  WEB_SEARCH_PRIVATE_READ_MODE_DESCRIPTIONS,
  WEB_SEARCH_PRIVATE_READ_MODE_HINTS,
  WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME,
  WEB_SEARCH_PRIVATE_READ_TITLE,
} from '#shared/utils/web-search-permission'
import BesidkaToolPermissions from '~/components/Profile/BesidkaTools/Permissions.vue'
import {
  BESIDKA_TOOL_PERMISSIONS_PANEL_KEY,
  BESIDKA_TOOL_PERMISSIONS_TITLE,
} from '~/utils/besidka-tool-permissions'
import {
  CHAT_TOOL_PERMISSIONS_DOCUMENTS_DESCRIPTION,
  CHAT_TOOL_PERMISSIONS_FIXED_RULES,
  CHAT_TOOL_PERMISSIONS_INTRO,
  CHAT_TOOL_PERMISSIONS_MEMORY_DESCRIPTION,
  CHAT_TOOL_PERMISSIONS_RUN_CODE_DESCRIPTION,
  CHAT_TOOL_PERMISSIONS_WEB_SEARCH_DESCRIPTION,
} from '~/utils/chat-tool-permissions'
import type {
  ToolPermissionChange,
  ToolPermissionGroup,
} from '~/utils/tool-permissions'

interface ChatToolLink {
  id: string
  icon: string
  title: string
  description: string
  run: () => void
}

const moreHeadingId = useId()
const sidePanel = useSidePanel()
const toolApprovalsFeature = useFeature('tool-approvals')
const codeExecutionFeature = useFeature('code-execution')
const besidkaToolsFeature = useFeature('besidka-tools')
const connectorsFeature = useFeature('connectors')
const documentsFeature = useFeature('documents')
const artifactsFeature = useFeature('artifacts')

const hasRunCode = computed<boolean>(() => {
  return codeExecutionFeature.value.active && toolApprovalsFeature.value.active
})

const hasDocumentTools = computed<boolean>(() => {
  return toolApprovalsFeature.value.active
    && (documentsFeature.value.active || artifactsFeature.value.active)
})

const memory = useMemoryToolPermissions()
const runCode = useRunCodePermission({ immediate: hasRunCode.value })
const webSearch = useWebSearchPermission({
  immediate: toolApprovalsFeature.value.active,
})
const documents = useDocumentPermissions({
  immediate: hasDocumentTools.value,
})

const documentTools = computed(() => {
  if (!hasDocumentTools.value) {
    return []
  }

  return documents.tools.value.filter((tool) => {
    return tool.name === 'native__write_artifacts'
      ? artifactsFeature.value.active
      : documentsFeature.value.active
  })
})

const isBusy = computed<boolean>(() => {
  return memory.isSaving.value
    || runCode.isSaving.value
    || webSearch.isSaving.value
    || documents.isSaving.value
})

const isLoading = computed<boolean>(() => {
  return toolApprovalsFeature.value.active
    && memory.status.value === 'pending'
    && !memory.tools.value.length
})

function toLoadErrorMessage(exception: unknown): string {
  return exception
    ? parseError(exception).message || 'The permissions did not load.'
    : ''
}

const loadErrorMessage = computed<string>(() => {
  return memory.tools.value.length
    ? ''
    : toLoadErrorMessage(memory.error.value)
})

const runCodeErrorMessage = computed<string>(() => {
  return hasRunCode.value && !runCode.mode.value
    ? toLoadErrorMessage(runCode.error.value)
    : ''
})

const webSearchErrorMessage = computed<string>(() => {
  return toolApprovalsFeature.value.active && !webSearch.mode.value
    ? toLoadErrorMessage(webSearch.error.value)
    : ''
})

const documentsErrorMessage = computed<string>(() => {
  return hasDocumentTools.value && !documents.tools.value.length
    ? toLoadErrorMessage(documents.error.value)
    : ''
})

const toolDescriptions = computed<Record<string, string>>(() => {
  const descriptions: Record<string, string> = {
    ...MEMORY_TOOL_PERMISSION_DESCRIPTIONS,
  }

  if (runCode.mode.value) {
    descriptions[RUN_CODE_REQUEST_TOOL_NAME]
      = RUN_CODE_REQUEST_MODE_DESCRIPTIONS[runCode.mode.value]
  }

  if (webSearch.mode.value) {
    descriptions[WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME]
      = WEB_SEARCH_PRIVATE_READ_MODE_DESCRIPTIONS[webSearch.mode.value]
  }

  for (const tool of documentTools.value) {
    descriptions[tool.name] = getDocumentPermissionDescription(tool.name, tool)
  }

  return descriptions
})

const groups = computed<ToolPermissionGroup[]>(() => {
  const memoryWrite = memory.tools.value.find((tool) => {
    return tool.name === MEMORY_ALWAYS_ALLOW_TOOL_NAME
  })
  const memoryGroup: ToolPermissionGroup = {
    id: 'memory',
    label: 'Memory',
    description: CHAT_TOOL_PERMISSIONS_MEMORY_DESCRIPTION,
    ...(memoryWrite?.mode === 'allow'
      ? { warning: MEMORY_TOOL_ALWAYS_ALLOW_WARNING }
      : {}),
    tools: toolApprovalsFeature.value.active
      ? memory.tools.value.map((tool) => {
        return {
          name: tool.name,
          title: tool.title,
          mode: tool.mode,
          modes: getAllowedMemoryToolModes(tool.name),
        }
      })
      : [],
  }
  const runCodeGroup: ToolPermissionGroup = {
    id: 'run-code',
    label: 'Run code',
    description: CHAT_TOOL_PERMISSIONS_RUN_CODE_DESCRIPTION,
    ...(runCodeErrorMessage.value
      ? { error: runCodeErrorMessage.value }
      : {}),
    tools: hasRunCode.value && runCode.mode.value
      ? [{
        name: RUN_CODE_REQUEST_TOOL_NAME,
        title: RUN_CODE_REQUEST_TITLE,
        mode: runCode.mode.value,
        modes: TOOL_PERMISSION_MODES,
      }]
      : [],
  }

  const webSearchGroup: ToolPermissionGroup = {
    id: 'web-search',
    label: 'Web search',
    description: CHAT_TOOL_PERMISSIONS_WEB_SEARCH_DESCRIPTION,
    ...(webSearch.mode.value === 'allow'
      ? { warning: WEB_SEARCH_PRIVATE_READ_ALWAYS_ALLOW_WARNING }
      : {}),
    ...(webSearchErrorMessage.value
      ? { error: webSearchErrorMessage.value }
      : {}),
    tools: toolApprovalsFeature.value.active && webSearch.mode.value
      ? [{
        name: WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME,
        title: WEB_SEARCH_PRIVATE_READ_TITLE,
        mode: webSearch.mode.value,
        modes: TOOL_PERMISSION_MODES,
        modeHints: WEB_SEARCH_PRIVATE_READ_MODE_HINTS,
      }]
      : [],
  }

  const isDocumentWriteAlwaysAllowed = documentTools.value.some((tool) => {
    return isDocumentWritePermission(tool.name)
      && tool.mode === 'allow'
      && !tool.isDefault
  })
  const documentsGroup: ToolPermissionGroup = {
    id: 'documents',
    label: 'Documents and artifacts',
    description: CHAT_TOOL_PERMISSIONS_DOCUMENTS_DESCRIPTION,
    ...(isDocumentWriteAlwaysAllowed
      ? { warning: DOCUMENT_ALWAYS_ALLOW_WARNING }
      : {}),
    ...(documentsErrorMessage.value
      ? { error: documentsErrorMessage.value }
      : {}),
    tools: documentTools.value.map((tool) => {
      return {
        name: tool.name,
        title: tool.title,
        mode: tool.mode,
        modes: TOOL_PERMISSION_MODES,
      }
    }),
  }

  return [memoryGroup, runCodeGroup, webSearchGroup, documentsGroup]
})

const links = computed<ChatToolLink[]>(() => {
  const items: ChatToolLink[] = []

  if (besidkaToolsFeature.value.active) {
    items.push({
      id: 'besidka',
      icon: 'lucide:wrench',
      title: 'Besidka tools',
      description: 'Read, change or delete your chats, files and projects.',
      run: openBesidkaTools,
    })
  }

  if (connectorsFeature.value.active) {
    items.push({
      id: 'connectors',
      icon: 'lucide:plug',
      title: 'Google and connectors',
      description: 'Each connector has its own tool permissions.',
      run: openConnectors,
    })
  }

  return items
})

function openBesidkaTools() {
  sidePanel.push({
    viewKey: BESIDKA_TOOL_PERMISSIONS_PANEL_KEY,
    title: BESIDKA_TOOL_PERMISSIONS_TITLE,
    component: BesidkaToolPermissions,
  })
}

async function openConnectors() {
  await navigateTo('/chats/connectors')
}

async function retry() {
  await memory.refresh()
}

async function retryGroup(groupId: string) {
  if (groupId === 'run-code') {
    await runCode.refresh()

    return
  }

  if (groupId === 'web-search') {
    await webSearch.refresh()

    return
  }

  if (groupId === 'documents') {
    await documents.refresh()
  }
}

async function setTool(name: string, mode: ToolPermissionMode) {
  if (isMemoryPermissionToolName(name)) {
    if (isMemoryToolModeAllowed(name, mode)) {
      await memory.save(name, mode)
    }

    return
  }

  if (name === RUN_CODE_REQUEST_TOOL_NAME) {
    await runCode.save(mode)

    return
  }

  if (name === WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME) {
    await webSearch.save(mode)

    return
  }

  if (isDocumentPermissionName(name)) {
    await documents.save(name, mode)
  }
}

async function onSetTools(changes: ToolPermissionChange[]) {
  for (const change of changes) {
    await setTool(change.name, change.mode)
  }
}

async function onSetGroup(
  _groupId: string,
  _mode: ToolPermissionMode,
  changes: ToolPermissionChange[],
) {
  await onSetTools(changes)
}
</script>
