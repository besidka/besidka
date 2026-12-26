<template>
  <div
    class="grid gap-6 py-4"
    data-testid="chat-context-panel"
  >
    <UiSidePanelSkeleton v-if="!data && !error" />
    <div
      v-else-if="error && !data"
      class="alert alert-error alert-soft items-start"
      role="alert"
      data-testid="chat-context-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="18"
        class="shrink-0"
      />
      <div class="grow">
        <p class="font-medium">
          Couldn't load this chat's context
        </p>
        <p class="text-sm">
          {{ errorMessage }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-sm hitslop"
        data-testid="chat-context-retry"
        @click="refresh()"
      >
        Retry
      </button>
    </div>
    <template v-else-if="data">
      <header
        class="grid gap-3"
        data-testid="chat-context-header"
      >
        <h3
          class="text-lg font-semibold leading-snug break-words"
          data-testid="chat-context-title"
        >
          {{ data.chat.title || 'Untitled chat' }}
        </h3>
        <div
          v-if="hasHeaderBadges"
          class="flex flex-wrap items-center gap-1.5"
        >
          <NuxtLink
            v-if="project"
            :to="`/chats/projects/${project.id}`"
            class="badge badge-soft badge-sm gap-1 max-w-full"
            data-testid="chat-context-project"
          >
            <Icon
              name="lucide:folder"
              size="12"
              class="shrink-0"
            />
            <span class="truncate">{{ project.name }}</span>
          </NuxtLink>
          <span
            v-if="data.chat.cost"
            v-tooltip="costTitle"
            class="badge badge-soft badge-sm"
            data-testid="chat-context-cost"
          >
            {{ formatMessageCost(
              data.chat.cost.amount,
              data.chat.cost.isEstimated,
            ) }}
          </span>
          <span
            v-if="voiceInputCost"
            v-tooltip="voiceInputTitle"
            class="badge badge-soft badge-sm gap-1"
            data-testid="chat-context-voice-cost"
          >
            <Icon
              name="lucide:mic"
              size="12"
            />
            {{ formatMessageCost(voiceInputCost.amount, true) }}
          </span>
          <span
            v-if="voiceChatCost"
            v-tooltip="voiceChatTitle"
            class="badge badge-soft badge-sm gap-1"
            data-testid="chat-context-voice-chat-cost"
          >
            <Icon
              name="lucide:audio-lines"
              size="12"
            />
            {{ formatMessageCost(voiceChatCost.amount, true) }}
          </span>
          <span
            v-if="readAloudCost"
            v-tooltip="readAloudTitle"
            class="badge badge-soft badge-sm gap-1"
            data-testid="chat-context-read-aloud-cost"
          >
            <Icon
              name="lucide:volume-2"
              size="12"
            />
            {{ formatMessageCost(readAloudCost.amount, true) }}
          </span>
          <span
            v-if="isShared"
            class="badge badge-soft badge-success badge-sm gap-1"
            data-testid="chat-context-shared"
          >
            <Icon
              name="lucide:link"
              size="12"
            />
            Shared
          </span>
          <span
            v-if="isMemoryExcluded"
            v-tooltip="CHAT_MEMORY_EXCLUSION_HELPER"
            class="badge badge-soft badge-sm gap-1"
            data-testid="chat-context-memory-excluded"
          >
            <Icon
              :name="CHAT_MEMORY_EXCLUSION_ICON"
              size="12"
            />
            {{ CHAT_MEMORY_EXCLUSION_INDICATOR }}
          </span>
        </div>
        <div
          v-if="hasActions"
          class="flex flex-wrap gap-x-2 gap-y-4"
        >
          <button
            v-if="data.kind === 'owned' || canBranchShared"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            :disabled="isBranching"
            data-testid="chat-context-branch"
            @click="onBranch"
          >
            <Icon
              name="lucide:git-branch-plus"
              size="16"
            />
            Branch
          </button>
          <button
            v-if="data.kind === 'owned'"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            data-testid="chat-context-share"
            @click="onShare"
          >
            <Icon
              name="lucide:share-2"
              size="16"
            />
            Share
          </button>
          <button
            v-if="data.kind === 'owned'"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            :disabled="pinSavingSlug === routeSlug"
            data-testid="chat-context-pin"
            @click="onTogglePin"
          >
            <Icon
              :name="isPinned ? 'lucide:pin-off' : 'lucide:pin'"
              size="16"
            />
            {{ isPinned ? 'Unpin' : 'Pin' }}
          </button>
          <button
            v-if="data.kind === 'owned'"
            v-tooltip="isMemoryExcluded
              ? CHAT_MEMORY_USE_HINT
              : CHAT_MEMORY_EXCLUSION_TOOLTIP"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            :disabled="memoryExclusionSavingSlug === routeSlug"
            data-testid="chat-context-memory-exclusion"
            @click="onToggleMemoryExclusion"
          >
            <Icon
              :name="isMemoryExcluded
                ? CHAT_MEMORY_ICON
                : CHAT_MEMORY_EXCLUSION_ICON"
              size="16"
            />
            {{ memoryToggleLabel }}
          </button>
          <button
            v-if="data.kind === 'owned'"
            v-tooltip="DEBUG_INFO_TITLE"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            :disabled="isCopyingDebugInfo"
            data-testid="chat-context-debug-info"
            @click="onCopyDebugInfo"
          >
            <Icon
              :name="debugInfoCopied ? 'lucide:check' : 'lucide:bug'"
              size="16"
            />
            {{ debugInfoCopied ? 'Copied' : 'Copy debug info' }}
          </button>
          <button
            v-if="data.kind === 'owned' && canSendFeedback"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            data-testid="chat-context-feedback"
            @click="onSendFeedback"
          >
            <Icon
              name="lucide:message-square-heart"
              size="16"
            />
            Send feedback
          </button>
          <button
            v-if="data.kind === 'owned' && isStandalone"
            type="button"
            class="btn btn-sm btn-soft hitslop"
            data-testid="chat-context-copy-url"
            @click="copyUrl"
          >
            <Icon
              :name="urlCopied ? 'lucide:check' : 'lucide:link-2'"
              size="16"
            />
            {{ urlCopied ? 'Copied' : 'Copy URL' }}
          </button>
          <span
            class="sr-only"
            role="status"
          >
            {{ debugInfoCopied ? 'Debug info copied' : '' }}
            {{ urlCopied ? 'URL copied' : '' }}
          </span>
        </div>
        <div
          v-if="debugInfoFallback"
          class="grid gap-3"
        >
          <textarea
            readonly
            rows="8"
            class="textarea textarea-sm w-full font-mono text-xs"
            aria-label="Debug info to copy"
            data-testid="chat-context-debug-info-fallback"
            :value="debugInfoFallback"
            @focus="selectFallbackText"
          />
          <button
            type="button"
            class="btn btn-xs btn-ghost justify-self-end hitslop"
            data-testid="chat-context-debug-info-hide"
            @click="clearDebugInfoFallback"
          >
            Hide
          </button>
        </div>
      </header>
      <p
        v-if="holdsGoogleData"
        class="flex items-start gap-1.5 text-xs text-base-content/70"
        data-testid="chat-context-google-data"
      >
        <Icon
          name="lucide:shield-check"
          size="14"
          class="mt-px shrink-0"
        />
        <span>
          This chat holds content from Google, so only models on the Google
          data list can answer here. Memory and TypeSafe AI skip this chat,
          web search is off for new messages, and a share link needs your
          confirmation.
        </span>
      </p>
      <p
        v-if="data.truncated"
        class="text-xs text-base-content/60"
        data-testid="chat-context-truncated"
      >
        Based on the latest {{ maxMessagesLabel }} messages.
      </p>
      <p
        v-if="!visibleGroups.length"
        class="text-sm text-base-content/60"
        data-testid="chat-context-empty"
      >
        Nothing here yet. Outputs, files and sources from this chat will
        appear here.
      </p>
      <div
        class="grid min-w-0 gap-2"
        data-testid="chat-context-sections"
      >
        <ChatContextPanelSection
          v-for="group in visibleGroups"
          :key="group.id"
          :section-id="group.id"
          :label="group.label"
          :count="group.total"
          :test-id="`chat-context-section-${group.id}`"
        >
          <template
            v-if="group.total > group.items.length"
            #before
          >
            <p
              class="shrink-0 px-3 text-xs text-base-content/60"
              :data-testid="`chat-context-section-${group.id}-capped`"
            >
              Showing the latest {{ group.items.length }}.
            </p>
          </template>
          <li
            v-for="item in group.items"
            :key="item.id"
          >
            <a
              v-if="item.href && item.kind !== 'google-file'"
              :href="item.href"
              target="_blank"
              rel="noopener noreferrer"
              class="chat-context-row"
              :data-testid="`chat-context-item-${item.kind}`"
            >
              <ChatContextPanelItem :item="item" />
              <Icon
                name="lucide:arrow-up-right"
                size="12"
                class="shrink-0 text-base-content/50"
              />
            </a>
            <button
              v-else
              type="button"
              class="chat-context-row"
              :data-testid="`chat-context-item-${item.kind}`"
              @click="onItemClick(item)"
            >
              <ChatContextPanelItem :item="item" />
            </button>
          </li>
          <template
            v-if="group.id === 'outputs' && hasAllArtifactsLink"
            #after
          >
            <div class="mt-1 shrink-0 border-t border-base-300 px-1 pt-2">
              <NuxtLink
                to="/chats/artifacts"
                class="chat-context-row min-h-11 text-sm"
                data-testid="chat-context-all-artifacts"
                @click="close"
              >
                <Icon
                  name="lucide:app-window"
                  size="14"
                  class="shrink-0"
                />
                <span class="grow">All artifacts</span>
                <Icon
                  name="lucide:arrow-right"
                  size="12"
                  class="shrink-0 text-base-content/50"
                />
              </NuxtLink>
            </div>
          </template>
          <template
            v-else-if="group.id === 'used' && hasManageConnectorsLink"
            #after
          >
            <div class="mt-1 shrink-0 border-t border-base-300 px-1 pt-2">
              <NuxtLink
                :to="manageConnectorsLink"
                class="chat-context-row min-h-11 text-sm"
                data-testid="chat-context-manage-connectors"
                @click="close"
              >
                <Icon
                  name="lucide:cable"
                  size="14"
                  class="shrink-0"
                />
                <span class="grow">Manage connectors</span>
                <Icon
                  name="lucide:arrow-right"
                  size="12"
                  class="shrink-0 text-base-content/50"
                />
              </NuxtLink>
            </div>
          </template>
        </ChatContextPanelSection>
        <ChatContextPanelApprovals v-if="data.kind === 'owned'" />
      </div>
    </template>
    <LazyChatImagePreview
      v-if="previewImage && previewSourceUrl"
      v-model:open="isImagePreviewOpen"
      :src="previewSourceUrl"
      :download-url="previewDownloadUrl"
      :alt="previewImage.title"
      :filename="previewImage.title"
      :is-ai-generated="true"
      :is-ai-edited="isEditedFileUrl(previewImage.meta?.url)"
    />
  </div>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import { isEditedFileUrl } from '#shared/utils/files'
import {
  LazyChatDocumentPreview,
  LazyChatOfficeOutputFilePreview,
} from '#components'
import type {
  ChatContextChat,
  ChatContextItem,
  ChatContextReadAloud,
  ChatContextVoiceChat,
  ChatContextVoiceInput,
} from '#shared/types/chat-context.d'
import { CHAT_CONTEXT_MAX_MESSAGES } from '#shared/utils/chat-context'
import { formatVoiceInputDuration } from '#shared/utils/voice-input'
import { isArtifactKind } from '#shared/utils/artifacts'
import { isDocumentFormat } from '#shared/utils/documents'
import { readGoogleFileToolCallId } from '#shared/utils/google-created-file'
import { formatMessageCost } from '#shared/utils/message-format'
import { toSafeLocalUrl } from '~/utils/chat-context'
import { getSafeFileLinks } from '~/utils/files'

interface ContextGroup {
  id: 'outputs' | 'inputs' | 'used'
  label: string
  items: ChatContextItem[]
  total: number
}

const DEBUG_INFO_TITLE = 'Copy ids and statuses to send to support. '
  + 'Never includes message text or keys.'

const { routeSlug } = useChatRoute()
const { data, error, refresh } = useChatContext()
const layout = useSidePanelLayout()
const { close, push: pushSidePanelView } = useSidePanel()
const { pushRegistered: pushGoogleFilePreview } = useGoogleFilePreview()
const { open: openArtifact } = useArtifactPanel()
const artifactsFeature = useFeature('artifacts')
const connectorsFeature = useFeature('connectors')
const {
  openShareModal,
  branchOwnedChat,
  branchSharedChat,
  sharedBranchTarget,
  isBranching,
  isModalOpen: isShareModalOpen,
} = useChatShare()
const {
  savingSlug: memoryExclusionSavingSlug,
  isChatMemoryExcluded,
  setChatMemoryExcluded,
} = useChatMemoryExclusion()

const { savingSlug: pinSavingSlug, toggleChatPin } = useChatPin()
const { isChatHoldingGoogleData } = useChatGoogleData()

const { isStandalone } = useStandaloneDisplay()
const feedbackFeature = useFeature('feedback')
const feedbackModal = useFeedbackModal()
const { copied: urlCopied, copyUrl } = useCurrentUrlCopy()

const {
  isCopying: isCopyingDebugInfo,
  copied: debugInfoCopied,
  fallbackReport: debugInfoFallback,
  copyDebugInfo,
  clearFallbackReport: clearDebugInfoFallback,
} = useChatDebugInfo()

const previewImage = shallowRef<ChatContextItem | null>(null)
const isImagePreviewOpen = shallowRef<boolean>(false)

const errorMessage = computed<string>(() => {
  return error.value
    ? parseError(error.value).message || 'Please try again.'
    : ''
})

const maxMessagesLabel = CHAT_CONTEXT_MAX_MESSAGES.toLocaleString('en-US')

const project = computed<ChatContextChat['project']>(() => {
  return data.value?.kind === 'owned' ? data.value.chat.project : null
})

const voiceInputCost = computed<ChatContextVoiceInput | null>(() => {
  return data.value?.kind === 'owned' ? data.value.chat.voiceInput : null
})

const voiceInputTitle = computed<string>(() => {
  const seconds = voiceInputCost.value?.seconds ?? 0

  return `Voice input, ${formatVoiceInputDuration(seconds)} of audio. `
    + 'Included in the chat total, estimated'
})

const voiceChatCost = computed<ChatContextVoiceChat | null>(() => {
  return data.value?.kind === 'owned' ? data.value.chat.voiceChat : null
})

const voiceChatTitle = computed<string>(() => {
  const seconds = voiceChatCost.value?.seconds ?? 0

  return `Voice chat, ${formatVoiceInputDuration(seconds)}. `
    + 'Included in the chat total, estimated'
})

const readAloudCost = computed<ChatContextReadAloud | null>(() => {
  return data.value?.kind === 'owned' ? data.value.chat.readAloud : null
})

const readAloudTitle = computed<string>(() => {
  const seconds = readAloudCost.value?.seconds ?? 0

  return `Read aloud, ${formatVoiceInputDuration(seconds)}. `
    + 'Included in the chat total, estimated'
})

const costTitle = computed<string>(() => {
  const parts = ['Chat total']

  if (data.value?.chat.cost?.isEstimated) {
    parts.push('partly estimated')
  }

  if (data.value?.truncated) {
    parts.push(`latest ${maxMessagesLabel} messages`)
  }

  return parts.join(', ')
})

const isShared = computed<boolean>(() => {
  return data.value?.kind === 'owned' && !!data.value.chat.share?.active
})

const isMemoryExcluded = computed<boolean>(() => {
  if (data.value?.kind !== 'owned') {
    return false
  }

  return isChatMemoryExcluded(routeSlug.value, data.value.chat.memoryExcluded)
})

const holdsGoogleData = computed<boolean>(() => {
  return data.value?.kind === 'owned'
    && isChatHoldingGoogleData(routeSlug.value)
})

const isPinned = computed<boolean>(() => {
  return data.value?.kind === 'owned' && !!data.value.chat.pinnedAt
})

const memoryToggleLabel = computed<string>(() => {
  return isMemoryExcluded.value
    ? CHAT_MEMORY_USE_LABEL
    : 'Exclude from memory'
})

const previewSourceUrl = computed<string | null>(() => {
  return toSafeLocalUrl(previewImage.value?.meta?.url)
})

const previewDownloadUrl = computed<string>(() => {
  const meta = previewImage.value?.meta

  return toSafeLocalUrl(meta?.downloadUrl) ?? previewSourceUrl.value ?? ''
})

const canBranchShared = computed<boolean>(() => {
  if (data.value?.kind !== 'shared') {
    return false
  }

  const target = sharedBranchTarget.value

  return data.value.chat.allowBranch
    && !!target?.allowBranch
    && target.slug === routeSlug.value
})

const hasHeaderBadges = computed<boolean>(() => {
  return !!project.value
    || !!data.value?.chat.cost
    || isShared.value
    || isMemoryExcluded.value
})

const hasActions = computed<boolean>(() => {
  return data.value?.kind === 'owned' || canBranchShared.value
})

const hasAllArtifactsLink = computed<boolean>(() => {
  return data.value?.kind === 'owned'
    && artifactsFeature.value.active
    && data.value.outputs.some((item) => {
      return item.kind === 'artifact'
    })
})

const hasManageConnectorsLink = computed<boolean>(() => {
  return data.value?.kind === 'owned'
    && connectorsFeature.value.active
    && data.value.used.some((item) => {
      return item.kind === 'connector'
    })
})

const manageConnectorsLink = computed<string>(() => {
  const connectorIds = new Set((data.value?.used ?? [])
    .filter(item => item.kind === 'connector' && item.meta?.connectorId)
    .map(item => item.meta!.connectorId!))
  const [connectorId] = connectorIds

  return connectorIds.size === 1 && connectorId
    ? `/chats/connectors?connector=${encodeURIComponent(connectorId)}`
    : '/chats/connectors'
})

const visibleGroups = computed<ContextGroup[]>(() => {
  if (!data.value) {
    return []
  }

  const { counts } = data.value
  const groups: ContextGroup[] = [
    {
      id: 'outputs',
      label: 'Outputs',
      items: data.value.outputs,
      total: counts.outputs,
    },
    {
      id: 'inputs',
      label: 'Inputs',
      items: data.value.inputs,
      total: counts.inputs,
    },
    { id: 'used', label: 'Used', items: data.value.used, total: counts.used },
  ]

  return groups.filter((group) => {
    return group.items.length > 0
  })
})

watch(isShareModalOpen, (open, wasOpen) => {
  if (!open && wasOpen) {
    refresh()
  }
})

async function onTogglePin() {
  if (data.value?.kind !== 'owned') {
    return
  }

  await toggleChatPin(data.value.chat)
}

function onShare() {
  openShareModal(routeSlug.value)
}

function onBranch() {
  if (data.value?.kind === 'shared') {
    branchSharedChat(routeSlug.value)

    return
  }

  branchOwnedChat(routeSlug.value)
}

watch(routeSlug, () => {
  clearDebugInfoFallback()
})

const canSendFeedback = computed<boolean>(() => {
  return feedbackFeature.value.enabled
})

async function onSendFeedback() {
  await feedbackModal.open({ channel: 'chat-panel' })
}

async function onCopyDebugInfo() {
  await copyDebugInfo(routeSlug.value)
}

function selectFallbackText(event: FocusEvent) {
  (event.target as HTMLTextAreaElement).select()
}

async function onToggleMemoryExclusion() {
  await setChatMemoryExcluded(routeSlug.value, !isMemoryExcluded.value)
}

function scrollToMessage(messageId: string) {
  const target = document.querySelector<HTMLElement>(
    `[data-message-id="${CSS.escape(messageId)}"]`,
  )

  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function openArtifactItem(item: ChatContextItem): boolean {
  const meta = item.meta
  const artifactId = meta?.artifactId
  const isSharedContext = data.value?.kind === 'shared'
  const version = isSharedContext
    ? meta?.version
    : meta?.latestVersion ?? meta?.version

  if (!artifactId || !version) {
    return false
  }

  openArtifact({
    artifactId,
    version,
    kind: isArtifactKind(meta.artifactKind) ? meta.artifactKind : null,
    title: item.title,
    source: isSharedContext ? 'shared' : 'owner',
    shareSlug: isSharedContext ? routeSlug.value : undefined,
  }, { push: true })

  return true
}

function openDocumentItem(item: ChatContextItem): boolean {
  const { documentId, documentFormat } = item.meta ?? {}

  if (!documentId || !isDocumentFormat(documentFormat)) {
    return false
  }

  pushSidePanelView({
    viewKey: `document:${documentId}`,
    title: item.title,
    mode: 'detail',
    component: LazyChatDocumentPreview,
    props: {
      documentId,
      format: documentFormat,
      title: item.title,
    },
  })

  return true
}

/**
 * Opens a file an assistant message saved without a `documents` row, such as
 * a Run code PDF (BES-568), in the same preview its card in the chat opens.
 * In a shared chat only a PDF opens: the text of Office files is read by an
 * owner-only route, so those rows scroll to their message instead.
 */
function openGeneratedFileItem(item: ChatContextItem): boolean {
  const { url, documentFormat } = item.meta ?? {}
  const links = url ? getSafeFileLinks(url) : null

  if (!links || !isDocumentFormat(documentFormat)) {
    return false
  }

  if (data.value?.kind === 'shared' && documentFormat !== 'pdf') {
    return false
  }

  pushSidePanelView({
    viewKey: `office-output:${links.storageKey}`,
    title: item.title,
    mode: 'detail',
    component: LazyChatOfficeOutputFilePreview,
    props: {
      file: {
        partIndex: 0,
        anchorId: '',
        filename: item.title,
        format: documentFormat,
        links,
      },
    },
  })

  return true
}

function openGoogleFileItem(item: ChatContextItem): boolean {
  const toolCallId = readGoogleFileToolCallId(item.id)

  return toolCallId !== null && pushGoogleFilePreview(toolCallId)
}

async function onItemClick(item: ChatContextItem) {
  if (item.kind === 'document' && openDocumentItem(item)) {
    return
  }

  if (item.kind === 'document' && openGeneratedFileItem(item)) {
    return
  }

  if (item.kind === 'google-file' && openGoogleFileItem(item)) {
    return
  }

  if (item.kind === 'artifact' && openArtifactItem(item)) {
    return
  }

  if (item.kind === 'image' && toSafeLocalUrl(item.meta?.url)) {
    previewImage.value = item
    isImagePreviewOpen.value = true

    return
  }

  if (layout.value === 'sheet') {
    close()
    await nextTick()
  }

  scrollToMessage(item.messageId)
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.chat-context-row {
  @apply flex w-full items-center gap-2 rounded-box px-2 py-1 text-left
    cursor-pointer transition-colors duration-150 hover:bg-base-200
    focus-visible:outline-2 focus-visible:-outline-offset-2
    focus-visible:outline-accent;
}
</style>
