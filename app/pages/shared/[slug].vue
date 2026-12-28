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
      <ChatSharedMessages
        v-model:selected-message-id="selectedMessageId"
        :messages="hydratedMessages"
        :share-slug="shareSlug"
        artifact-source="shared"
        :author-name="data.author?.name ?? null"
        :author-image="data.author?.image ?? null"
        :show-metadata="data.showMetadata"
        :show-branch="data.allowBranch"
        @branch="onBranchFromMessage"
      />
    </ChatContainer>
  </template>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ModelTool } from '#shared/types/providers.d'
import { hydrateMessageUsage } from '#shared/utils/message-metadata'
import { resolveShareDescription } from '#shared/utils/og-description'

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

const selectedMessageId = shallowRef<string | null>(null)

const { loggedIn } = useAuth()
const {
  isBranching,
  isSendingToApp,
  sharedBranchTarget,
  branchSharedChat,
  sendSharedChatToApp,
} = useChatShare()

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
