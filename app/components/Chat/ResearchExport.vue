<template>
  <div
    v-if="messageId && (actions.length > 0 || copies.length > 0)"
    class="grid gap-2"
    data-testid="research-export"
  >
    <details
      v-if="actions.length > 0"
      ref="dropdownRef"
      class="dropdown dropdown-top relative z-20 open:z-40"
    >
      <summary
        class="btn btn-sm btn-soft hitslop"
        :class="{ 'btn-disabled': pendingTarget }"
        :aria-disabled="pendingTarget ? 'true' : undefined"
        data-testid="research-export-trigger"
        @click="onTriggerClick"
      >
        <Icon
          :name="pendingTarget ? 'lucide:loader-circle' : 'lucide:file-down'"
          size="16"
          :class="{ 'motion-safe:animate-spin': pendingTarget }"
          aria-hidden="true"
        />
        Export report
      </summary>
      <div class="dropdown-content z-50 w-56 pb-2">
        <div class="rounded-box bg-base-100 shadow-lg">
          <ul
            tabindex="0"
            class="menu menu-sm menu-touch rounded-box w-56 p-1"
          >
            <li
              v-for="action in actions"
              :key="action.target"
            >
              <button
                type="button"
                :data-testid="`research-export-${action.target}`"
                @click="onExport(action.target)"
              >
                <Icon
                  :name="action.icon"
                  size="14"
                  aria-hidden="true"
                />
                {{ action.label }}
              </button>
            </li>
          </ul>
        </div>
      </div>
    </details>
    <template
      v-for="part in copies"
      :key="part.type === ARTIFACT_DATA_PART_TYPE
        ? part.data.artifactId
        : part.data.documentId"
    >
      <ChatArtifactCard
        v-if="part.type === ARTIFACT_DATA_PART_TYPE"
        :part="part"
        source="owner"
      />
      <ChatDocument
        v-else
        :part="part"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { parseError } from 'evlog'
import type { ResearchExportTarget } from '#shared/types/research-export.d'
import { ARTIFACT_DATA_PART_TYPE } from '#shared/utils/artifacts'
import type { ResearchExportCopy } from '~/utils/research-exports'
import {
  listResearchExports,
  toResearchExportCopy,
} from '~/utils/research-exports'
import { DOCUMENT_FORMAT_ICONS } from '~/utils/document-ui'

interface ExportAction {
  target: ResearchExportTarget
  label: string
  icon: string
}

const props = defineProps<{
  message: Pick<UIMessage, 'id'>
}>()

const nuxtApp = useNuxtApp()
const { routeSlug } = useChatRoute()
const { open: openArtifact } = useArtifactPanel()
const { data: chatContext } = useChatContext()

const exportFeature = useFeature('research.export')
const pdfFeature = useFeature('documents.pdf')
const docxFeature = useFeature('documents.docx')
const artifactsFeature = useFeature('artifacts')

const dropdownRef = useTemplateRef<HTMLDetailsElement>('dropdownRef')
const pendingTarget = shallowRef<ResearchExportTarget | null>(null)
const newCopies = shallowRef<
  Partial<Record<ResearchExportTarget, ResearchExportCopy>>
>({})

const messageId = computed<string>(() => {
  return props.message.id
})

const actions = computed<ExportAction[]>(() => {
  if (!exportFeature.value.active) {
    return []
  }

  const candidates: (ExportAction & { isActive: boolean })[] = [
    {
      target: 'docx',
      label: 'Word document',
      icon: DOCUMENT_FORMAT_ICONS.docx,
      isActive: docxFeature.value.active,
    },
    {
      target: 'pdf',
      label: 'PDF document',
      icon: DOCUMENT_FORMAT_ICONS.pdf,
      isActive: pdfFeature.value.active,
    },
    {
      target: 'artifact',
      label: 'Open as artifact',
      icon: 'lucide:panel-right-open',
      isActive: artifactsFeature.value.active,
    },
  ]

  return candidates.filter(candidate => candidate.isActive)
})

/**
 * The copies of this report that its owner already made, one for each target.
 * A copy made just now shows before the context of the chat is loaded again.
 * After that the context wins, because it knows a newer version of an artifact.
 */
const copies = computed<ResearchExportCopy[]>(() => {
  const outputs = exportFeature.value.active
    ? chatContext.value?.outputs ?? []
    : []

  const listedCopies = listResearchExports(outputs, messageId.value)

  return Object.values({
    ...listedCopies,
    ...newCopies.value,
    ...listedCopies,
  }).filter((copy) => {
    return copy.type !== ARTIFACT_DATA_PART_TYPE
      || artifactsFeature.value.active
  })
})

useDropdownKeyboard(dropdownRef)

onClickOutside(dropdownRef, closeDropdown)

function closeDropdown() {
  if (dropdownRef.value?.open) {
    dropdownRef.value.open = false
  }
}

function onTriggerClick(event: MouseEvent) {
  if (pendingTarget.value) {
    event.preventDefault()
  }
}

async function onExport(target: ResearchExportTarget) {
  closeDropdown()

  if (pendingTarget.value) {
    return
  }

  pendingTarget.value = target

  try {
    const result = await $fetch(
      `/api/v1/chats/${routeSlug.value}/research/export`,
      {
        method: 'POST',
        body: { messageId: messageId.value, target },
      },
    )

    newCopies.value = {
      ...newCopies.value,
      [target]: toResearchExportCopy(result),
    }

    if (result.target === 'artifact') {
      openArtifact({
        artifactId: result.artifactId,
        version: result.version,
        kind: result.kind,
        title: result.title,
        source: 'owner',
      })
    }

    await nuxtApp.callHook('chat:context-changed')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to export the report',
      parsedException.why,
    )
  } finally {
    pendingTarget.value = null
  }
}
</script>
