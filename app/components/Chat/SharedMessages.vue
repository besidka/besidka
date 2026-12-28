<template>
  <div
    v-for="m in messages"
    :key="`message-${m.id}`"
    ref="messagesDomRefs"
    :data-role="m.role"
    :data-message-id="m.id"
    class="relative mt-3 first:mt-0"
  >
    <ChatMessage
      :role="m.role"
      :message-id="m.id"
      :is-selected="selectedMessageId === m.id"
      :any-selected="selectedMessageId !== null"
      :author-name="authorName"
      :author-image="authorImage"
      :class="{
        'chat-message--fit-content': shouldFitMessageBubble(m),
      }"
      @select="onMessageSelect"
    >
      <ChatFiles :message="m" />
      <ChatDriveFiles :message="m" />
      <ChatDeepResearchMeta
        v-if="hasResearchMetaPart(m)"
        :message="m"
      />
      <ChatReasoning
        :message="m"
        :reasoning-level="m.reasoning"
        status="ready"
        :turn-started-at="0"
        :reasoning-accumulated-ms="0"
        :reasoning-segment-started-at="0"
        :is-turn-thinking-held="false"
        is-shared
      />
      <div
        v-for="(part, index) in getRenderedMessageParts(m)"
        :key="`message-${m.id}-${getRenderedPartKey(m, index)}`"
        :class="{
          '[--block-space:1rem]':
            getSharedRenderModel(m).textContinuations[index],
        }"
      >
        <ChatGeneratedImageCarousel
          v-if="getImageCarousel(m, part)"
          :parts="getImageCarousel(m, part) ?? []"
          :message-role="m.role"
          :gallery="getSharedRenderModel(m).gallery"
        />
        <ChatGeneratedImage
          v-else-if="shouldRenderGenerateImageToolPart(m, part)
            || isAssistantGeneratedImageFilePart(m, part)
          "
          :message-role="m.role"
          :part="part"
          :gallery="getSharedRenderModel(m).gallery"
        />
        <ChatArtifactCard
          v-else-if="isArtifactMessagePart(part)"
          :part="part"
          :source="artifactSource"
          :share-slug="shareSlug"
        />
        <ChatDocument
          v-else-if="isDocumentPart(part)"
          :part="part"
          :is-streaming="false"
        />
        <div
          v-else-if="isChatErrorTextPart(part)"
          class="chat-markdown"
        >
          <ChatErrorCard :error="part.error" />
        </div>
        <div
          v-else-if="isPersistedFailureTextPart(m, part)"
          class="chat-markdown"
        >
          <ChatErrorCard
            :error="getPersistedFailureErrorPayload(m, part)"
          />
        </div>
        <MDCCached
          v-else-if="part.type === 'text'"
          :key="`mdc-${m.id}-part-${index}`"
          :value="m.role === 'user'
            ? part.text
            : getSharedAssistantText(part.text)
          "
          :cache-key="`mdc-${m.id}-part-${index}`"
          :components="messageComponents"
          :parser-options="getParserOptions(m.role)"
          class="chat-markdown js-message-text"
          :class="{ 'research-report': hasResearchMetaPart(m) }"
          :unwrap="getUnwrap(m.role)"
        />
      </div>
      <ChatUrlSources :message="m" />
    </ChatMessage>
  </div>
  <ClientOnly>
    <LazyChatContextMenu
      v-if="selectedMessageId"
      :key="selectedMessageId"
      :message-id="selectedMessageId"
      :anchor-el="selectedAnchorEl"
      :info="selectedMessageInfo"
      :pointer="selectedPointer"
      :show-branch="showBranch"
      :show-delete="false"
      :copy-text="selectedMessageCopyText"
      @branch="emit('branch', $event)"
      @close="clearMessageSelection"
    />
  </ClientOnly>
</template>

<script setup lang="ts">
import type { FileUIPart, TextUIPart, UIMessage } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ModelTool } from '#shared/types/providers.d'
import type { ArtifactPanelSource } from '~/composables/artifacts'
import { resolveMessageMenuInfo } from '#shared/utils/message-metadata'
import {
  getPersistedFailureErrorPayload,
  isPersistedFailureTextPart,
} from '~/utils/chat-failure-notice'
import {
  getDisplayMessageParts,
  groupGeneratedImageParts,
  isAssistantGeneratedImageFilePart,
  shouldFitMessageBubble,
  shouldRenderGenerateImageToolPart,
} from '~/utils/generated-images'
import { getTextContinuations } from '~/utils/message-part-spacing'
import {
  collectArtifactVersions,
  getRenderedPartKeys,
  isArtifactMessagePart,
  orderOutputCardPartsLast,
} from '~/utils/artifact-parts'
import { resolveSandboxFileLinks } from '~/utils/office-output-files'

/**
 * The messages of a chat that somebody shares, by a public link or inside an
 * organization. Nobody can write in it, and the menu of a message copies the
 * text or starts an own copy of the chat.
 */

interface SharedMessage {
  id: string
  role: UIMessage['role']
  parts: UIMessage['parts']
  reasoning: ReasoningLevel
  createdAt?: string | number
  usage?: MessageUsage
  tools?: ModelTool[]
}

const props = defineProps<{
  messages: SharedMessage[]
  shareSlug: string
  artifactSource: ArtifactPanelSource
  authorName: string | null
  authorImage: string | null
  showMetadata: boolean
  showBranch: boolean
}>()

const emit = defineEmits<{
  branch: [messageId: string]
}>()

const selectedMessageId = defineModel<string | null>('selectedMessageId', {
  required: true,
})

const sharedArtifactVersions = useSharedArtifactVersions()

watch(() => props.messages, (messages) => {
  sharedArtifactVersions.value = collectArtifactVersions(messages)
}, { immediate: true })

const {
  messageComponents,
  getUnwrap,
  getParserOptions,
} = useChatFormat()

useConnectorLibrary()

const { hapticRigid, hapticSoft } = useHaptics()
const nuxtApp = useNuxtApp()

const messagesDomRefs = useTemplateRef<HTMLDivElement[]>('messagesDomRefs')

const selectedAnchorEl = shallowRef<HTMLElement | null>(null)
const selectedPointer = shallowRef<{ x: number, y: number } | null>(null)

const isSharedChatMessageSelected = useState<boolean>(
  'shared-chat-message-selected',
  () => false,
)

function getSharedAssistantText(text: string): string {
  return resolveSandboxFileLinks(stripModelCitationMarkers(text), [])
}

type SharedRenderModel = ReturnType<
  typeof groupGeneratedImageParts<UIMessage['parts'][number]>
> & { textContinuations: boolean[] }

const sharedRenderModels = new WeakMap<object, SharedRenderModel>()

function getSharedRenderModel(
  message: Pick<UIMessage, 'role' | 'parts'>,
): SharedRenderModel {
  const cached = sharedRenderModels.get(message.parts)

  if (cached) {
    return cached
  }

  const displayParts = getDisplayMessageParts(message)
  const grouped = groupGeneratedImageParts(
    message,
    orderOutputCardPartsLast(displayParts),
    getRenderedPartKeys(displayParts),
  )
  const model: SharedRenderModel = {
    ...grouped,
    textContinuations: getTextContinuations(
      message as UIMessage,
      grouped.parts,
    ),
  }

  sharedRenderModels.set(message.parts, model)

  return model
}

function getRenderedMessageParts(
  message: Pick<UIMessage, 'role' | 'parts'>,
): UIMessage['parts'] {
  return getSharedRenderModel(message).parts
}

function getRenderedPartKey(
  message: Pick<UIMessage, 'role' | 'parts'>,
  index: number,
): string {
  return getSharedRenderModel(message).keys[index] ?? `part-${index}`
}

function getImageCarousel(
  message: Pick<UIMessage, 'role' | 'parts'>,
  part: UIMessage['parts'][number],
): FileUIPart[] | null {
  return getSharedRenderModel(message).carousels.get(part) ?? null
}

function isTextUIPart(
  message: Pick<UIMessage, 'role'>,
  part: UIMessage['parts'][number],
): part is TextUIPart {
  return part.type === 'text'
    && !isChatErrorTextPart(part)
    && !isPersistedFailureTextPart(message, part)
    && part.text.trim().length > 0
}

const selectedMessageCopyText = computed<string | null>(() => {
  const selectedMessage = props.messages.find((message) => {
    return message.id === selectedMessageId.value
  })

  if (!selectedMessage) {
    return null
  }

  const textParts = selectedMessage.parts.filter((part) => {
    return isTextUIPart(selectedMessage, part)
  })

  if (textParts.length === 0) {
    return null
  }

  return textParts.map((part) => {
    return selectedMessage.role === 'assistant'
      ? getSharedAssistantText(part.text)
      : part.text
  }).join('\n\n')
})

function onMessageSelect(
  messageId: string,
  pointer?: { x: number, y: number },
) {
  if (selectedMessageId.value === messageId) return

  hapticRigid()

  selectedMessageId.value = messageId
  selectedPointer.value = pointer ?? null
  isSharedChatMessageSelected.value = true

  nuxtApp.callHook('chat:message-selected', messageId)

  const messageIndex = props.messages.findIndex((message) => {
    return message.id === messageId
  })

  selectedAnchorEl.value = messagesDomRefs.value?.[messageIndex] ?? null
}

function resetMessageSelection() {
  selectedMessageId.value = null
  selectedAnchorEl.value = null
  selectedPointer.value = null
  isSharedChatMessageSelected.value = false

  nuxtApp.callHook('chat:message-selected', null)
}

function clearMessageSelection() {
  hapticSoft()

  resetMessageSelection()
}

const isE2eTestHooksEnabled = useRuntimeConfig().public.e2eTestHooksEnabled

if (import.meta.client) {
  onMounted(() => {
    if (!import.meta.dev && !isE2eTestHooksEnabled) {
      return
    }

    const testWindow = window as typeof window & {
      __besidkaChatTest?: {
        selectMessage: (messageId: string) => void
      }
    }

    testWindow.__besidkaChatTest = {
      selectMessage: onMessageSelect,
    }
  })

  onUnmounted(() => {
    if (!import.meta.dev && !isE2eTestHooksEnabled) {
      return
    }

    const testWindow = window as typeof window & {
      __besidkaChatTest?: {
        selectMessage: (messageId: string) => void
      }
    }

    delete testWindow.__besidkaChatTest
  })
}

watch(() => props.shareSlug, () => {
  if (!selectedMessageId.value) {
    return
  }

  resetMessageSelection()
})

onUnmounted(() => {
  isSharedChatMessageSelected.value = false
})

const selectedMessageInfo = computed(() => {
  if (!props.showMetadata) {
    return null
  }

  const menuMessages = props.messages.map((message) => {
    return {
      id: message.id,
      role: message.role,
      parts: message.parts,
      reasoning: message.reasoning,
      createdAt: message.createdAt,
      metadata: {
        usage: message.usage,
        createdAt: message.createdAt,
      },
      tools: message.tools,
    }
  })

  return resolveMessageMenuInfo(menuMessages, selectedMessageId.value)
})
</script>

<style scoped>
.chat-message--fit-content :deep(.js-chat-bubble) {
  width: fit-content;
  max-width: 100%;
}
</style>
