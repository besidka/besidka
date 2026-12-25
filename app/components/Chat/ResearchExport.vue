<template>
  <div
    v-if="actions.length > 0 && messageId"
    class="mt-3"
    data-testid="research-export"
  >
    <details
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
    <ChatDocument
      v-for="part in documentParts"
      :key="part.data.documentId"
      :part="part"
    />
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import { parseError } from 'evlog'
import type { ResearchExportTarget } from '#shared/types/research-export.d'
import type { DataDocumentPart } from '#shared/utils/documents'
import { DOCUMENT_DATA_PART_TYPE } from '#shared/utils/documents'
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

const exportFeature = useFeature('research.export')
const pdfFeature = useFeature('documents.pdf')
const docxFeature = useFeature('documents.docx')
const artifactsFeature = useFeature('artifacts')

const dropdownRef = useTemplateRef<HTMLDetailsElement>('dropdownRef')
const pendingTarget = shallowRef<ResearchExportTarget | null>(null)
const documentParts = shallowRef<DataDocumentPart[]>([])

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

function showDocument(part: DataDocumentPart) {
  documentParts.value = [
    ...documentParts.value.filter((shown) => {
      return shown.data.documentId !== part.data.documentId
        && shown.data.format !== part.data.format
    }),
    part,
  ]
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

    if (result.target === 'artifact') {
      openArtifact({
        artifactId: result.artifactId,
        version: result.version,
        kind: result.kind,
        title: result.title,
        source: 'owner',
      })
    } else {
      showDocument({
        type: DOCUMENT_DATA_PART_TYPE,
        data: {
          documentId: result.documentId,
          format: result.target,
          title: result.title,
          specVersion: 1,
          status: 'spec_ready',
        },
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
