<template>
  <div
    v-if="isNotFound"
    data-testid="shared-not-found"
    class="
      relative z-30 grid place-items-center p-4
      min-h-[calc(100svh_-_2_*_var(--sat)_-_var(--sab))]
      max-sm:min-h-[calc(100svh_-_2_*_(var(--sat)_+_var(--sab))_-_6rem)]
    "
  >
    <div class="flex max-w-md flex-col items-center gap-3 text-center">
      <Icon
        name="lucide:link-2-off"
        size="32"
        class="text-base-content/60"
        aria-hidden="true"
      />
      <h1 class="text-xl font-bold">
        This shared chat is no longer available
      </h1>
      <p class="text-sm text-base-content/70">
        The link may have expired, been revoked, or never existed.
      </p>
      <UiButton
        to="/"
        text="Go home"
      />
    </div>
  </div>
  <template v-else-if="data">
    <ChatContainer class="!gap-0 pb-16">
      <div class="w-screen sm:w-4xl sm:max-w-chat-column mx-auto px-4 sm:px-24">
        <div
          v-if="showOpenInSafariHint"
          data-testid="shared-open-in-safari-hint"
          role="alert"
          class="alert alert-info alert-soft mb-3 !shadow-lg"
        >
          <Icon name="lucide:info" size="16" class="shrink-0" />
          <span class="text-xs sm:text-sm">
            For the best experience, open this page in Safari — tap the
            ••• (or share) menu and choose "Open in Safari".
          </span>
          <UiButton
            circle
            ghost
            size="xs"
            text="Dismiss"
            icon-only
            icon-name="lucide:x"
            @click="dismissOpenInSafariHint"
          />
        </div>
        <UiBubble
          class="!block shadow-none transition-opacity"
          :class="{ 'opacity-90 blur-md': selectedMessageId !== null }"
        >
          <div
            class="
              flex flex-col gap-3
              md:flex-row md:items-center md:justify-between
            "
          >
            <div class="flex min-w-0 items-center gap-2">
              <div class="max-sm:hidden">
                <SharedExitLink />
              </div>
              <h1
                data-testid="shared-chat-title"
                class="text-sm sm:text-base font-semibold truncate"
              >
                {{ data.title || 'Shared chat' }}
              </h1>
            </div>
            <div
              class="
                flex flex-col gap-2 shrink-0
                md:flex-row md:items-center
              "
            >
              <UiButton
                v-if="showOpenInApp"
                data-testid="shared-open-in-app"
                ghost
                text="Open in the app"
                icon-name="lucide:smartphone"
                size="sm"
                class="max-md:btn-block max-md:w-full"
                :disabled="isSendingToApp"
                @click="sendSharedChatToApp(shareSlug)"
              />
              <UiButton
                v-if="data.allowBranch && loggedIn"
                data-testid="shared-add-to-chats"
                text="Add To My Chats"
                icon-name="lucide:git-fork"
                size="sm"
                class="max-md:btn-block max-md:w-full"
                :disabled="isBranching"
                @click="branchSharedChat(shareSlug)"
              />
              <UiButton
                v-else-if="data.allowBranch"
                data-testid="shared-add-to-chats"
                to="/signin"
                text="Sign in to add to your chats"
                icon-name="lucide:git-fork"
                size="sm"
                class="max-md:btn-block max-md:w-full"
              />
            </div>
          </div>

          <details
            class="group collapse mt-4 md:mt-2"
            :open="isSettingsExpanded"
          >
            <summary
              data-testid="shared-settings-toggle"
              class="collapse-title flex items-center gap-1 p-0 text-xs"
              @click.prevent="isSettingsExpanded = !isSettingsExpanded"
            >
              <Icon name="lucide:settings-2" size="12" />
              <span>Share settings</span>
              <Icon
                name="lucide:chevron-right"
                class="
                  size-4 text-base-content/60 transition-transform
                  group-open:rotate-90
                "
              />
            </summary>
            <div
              v-if="isSettingsExpanded"
              class="collapse-content mt-3 px-0 pb-0"
            >
              <div class="flex flex-col gap-1.5">
                <div
                  v-for="setting in shareSettings"
                  :key="setting.label"
                  class="flex items-center justify-between gap-3"
                >
                  <span class="text-xs text-base-content/70">
                    {{ setting.label }}
                  </span>
                  <span
                    class="text-sm font-medium"
                    :class="setting.enabled ? 'text-success' : 'text-error'"
                  >
                    {{ setting.enabled ? 'Yes' : 'No' }}
                  </span>
                </div>
              </div>
            </div>
          </details>
        </UiBubble>
      </div>
      <div
        v-for="m in hydratedMessages"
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
          :author-name="data.author?.name ?? null"
          :author-image="data.author?.image ?? null"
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
              source="shared"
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
    </ChatContainer>

    <ClientOnly>
      <LazyChatContextMenu
        v-if="selectedMessageId"
        :key="selectedMessageId"
        :message-id="selectedMessageId"
        :anchor-el="selectedAnchorEl"
        :info="selectedMessageInfo"
        :pointer="selectedPointer"
        :show-branch="data.allowBranch"
        :show-delete="false"
        :copy-text="selectedMessageCopyText"
        @branch="onBranchFromMessage"
        @close="clearMessageSelection"
      />
    </ClientOnly>
  </template>
</template>

<script setup lang="ts">
import type { FileUIPart, TextUIPart, UIMessage } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ModelTool } from '#shared/types/providers.d'
import {
  hydrateMessageUsage,
  resolveMessageMenuInfo,
} from '#shared/utils/message-metadata'
import { resolveShareDescription } from '#shared/utils/og-description'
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

interface SharedChatMessage {
  id: string
  role: UIMessage['role']
  parts: UIMessage['parts']
  reasoning: ReasoningLevel
  createdAt?: string | number
  usage?: MessageUsage
  tools?: ModelTool[]
}

interface SharedChatAuthor {
  name: string | null
  image: string | null
}

interface SharedChatResponse {
  title: string
  indexable: boolean
  showFiles: boolean
  showMetadata: boolean
  showAuthorAvatar: boolean
  allowBranch: boolean
  author: SharedChatAuthor | null
  messages: SharedChatMessage[]
}

interface ShareSettingRow {
  label: string
  enabled: boolean
}

definePageMeta({
  auth: false,
  layout: 'shared',
})

const route = useRoute('shared-slug')

const shareSlug = computed<string>(() => route.params.slug)

const key = computed<string>(() => {
  return `shared-${shareSlug.value}`
})

const { data, error } = await useFetch<SharedChatResponse>(
  () => `/api/v1/shared/${shareSlug.value}`,
  { key },
)

const hydratedMessages = computed(() => {
  return (data.value?.messages ?? []).map(hydrateMessageUsage)
})

const sharedArtifactVersions = useSharedArtifactVersions()

watch(hydratedMessages, (messages) => {
  sharedArtifactVersions.value = collectArtifactVersions(messages)
}, { immediate: true })

const isNotFound = computed<boolean>(() => {
  return Boolean(error.value) || !data.value
})

if (import.meta.server) {
  const event = useRequestEvent()
  const robotsHeader = useResponseHeader('X-Robots-Tag')

  robotsHeader.value = data.value?.indexable
    ? 'index, follow'
    : 'noindex, nofollow'

  if (event && isNotFound.value) {
    setResponseStatus(event, error.value?.statusCode ?? 404)
  }
}

const description = computed<string>(() => {
  const firstUserMessage = data.value?.messages.find((message) => {
    return message.role === 'user'
  })

  return resolveShareDescription(
    firstUserMessage?.parts,
    data.value?.indexable ?? false,
  )
})

// Titles are model-generated from the first user message. Link-preview scrapers
// ignore robots, so social tags stay neutral unless indexing was opted into.
const socialTitle = computed<string>(() => {
  if (!data.value?.indexable) {
    return 'Shared chat'
  }

  return data.value.title || 'Shared chat'
})

useSeoMeta({
  title: () => data.value?.title || 'Shared chat',
  description: () => description.value,
  robots: () => data.value?.indexable ? 'index, follow' : 'noindex, nofollow',
  ogTitle: () => socialTitle.value,
  ogDescription: () => description.value,
  twitterCard: 'summary_large_image',
  twitterTitle: () => socialTitle.value,
  twitterDescription: () => description.value,
})

const {
  messageComponents,
  getUnwrap,
  getParserOptions,
} = useChatFormat()

useConnectorLibrary()

const { loggedIn } = useAuth()
const {
  isBranching,
  isSendingToApp,
  sharedBranchTarget,
  branchSharedChat,
  sendSharedChatToApp,
} = useChatShare()

const { hapticRigid, hapticSoft } = useHaptics()
const nuxtApp = useNuxtApp()

const messagesDomRefs = useTemplateRef<HTMLDivElement[]>('messagesDomRefs')

const selectedMessageId = shallowRef<string | null>(null)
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
  const selectedMessage = data.value?.messages.find((message) => {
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

  const messageIndex = data.value?.messages.findIndex((message) => {
    return message.id === messageId
  }) ?? -1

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

watch(shareSlug, () => {
  if (!selectedMessageId.value) {
    return
  }

  resetMessageSelection()
})

watch([data, shareSlug], ([nextData, nextShareSlug]) => {
  if (!nextData) {
    sharedBranchTarget.value = null

    return
  }

  sharedBranchTarget.value = {
    slug: nextShareSlug,
    allowBranch: nextData.allowBranch,
  }
}, { immediate: true })

onUnmounted(() => {
  sharedBranchTarget.value = null
  isSharedChatMessageSelected.value = false
})

const selectedMessageInfo = computed(() => {
  if (!data.value?.showMetadata) {
    return null
  }

  const menuMessages = data.value.messages.map((message) => {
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

async function onBranchFromMessage(messageId: string) {
  if (!loggedIn.value) {
    await navigateTo('/signin')

    return
  }

  await branchSharedChat(shareSlug.value, messageId)
}

const isSettingsExpanded = shallowRef<boolean>(false)
const showOpenInSafariHint = shallowRef<boolean>(false)
const isExternalBrowser = shallowRef<boolean>(false)

const {
  data: pushStatus,
  execute: fetchPushStatus,
} = useLazyFetch('/api/v1/push/status', {
  server: false,
  immediate: false,
})

const showOpenInApp = computed<boolean>(() => {
  return isExternalBrowser.value
    && loggedIn.value
    && Boolean(pushStatus.value?.subscribed)
})

onMounted(async () => {
  showOpenInSafariHint.value = isIosInAppBrowser()
  isExternalBrowser.value = isExternalBrowserContext()

  if (isExternalBrowser.value && loggedIn.value) {
    await fetchPushStatus()
  }
})

function dismissOpenInSafariHint(): void {
  showOpenInSafariHint.value = false
}

const shareSettings = computed<ShareSettingRow[]>(() => {
  if (!data.value) {
    return []
  }

  return [
    {
      label: 'Allowed in search',
      enabled: data.value.indexable,
    },
    {
      label: 'Show images & file names',
      enabled: data.value.showFiles,
    },
    {
      label: 'Show message details',
      enabled: data.value.showMetadata,
    },
    {
      label: 'Allow branching',
      enabled: data.value.allowBranch,
    },
  ]
})
</script>

<style scoped>
.chat-message--fit-content :deep(.js-chat-bubble) {
  width: fit-content;
  max-width: 100%;
}
</style>
