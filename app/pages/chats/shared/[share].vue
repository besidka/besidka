<template>
  <SpaceNotShared
    v-if="!data"
    title="This is not shared with you"
    text="Its author stopped sharing it, or shares it with other people."
    link-text="Shared with me"
    :link-to="SHARED_HISTORY_PATH"
  />
  <ChatContainer
    v-else-if="data.kind !== 'chat'"
    class="z-30 !gap-0 pb-16"
  >
    <div class="w-screen sm:w-4xl sm:max-w-chat-column mx-auto px-4 sm:px-24">
      <SpaceItemView
        :title="data.title"
        :content="data.content"
        artifact-source="space-share"
        :share-slug="data.slug"
        :can-copy="!data.isOwn"
        :is-copying="isCopying"
        @copy="copy(data.slug)"
      >
        <template #about>
          {{ aboutText }}
          <UiLocalDate :value="data.sharedAt" />
        </template>
      </SpaceItemView>
    </div>
  </ChatContainer>
  <ChatContainer
    v-else
    class="z-30 !gap-0 pb-16"
  >
    <div class="w-screen sm:w-4xl sm:max-w-chat-column mx-auto px-4 sm:px-24">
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
          <div class="min-w-0">
            <h1
              data-testid="space-share-title"
              class="text-sm sm:text-base font-semibold wrap-anywhere"
            >
              {{ data.title || 'Shared chat' }}
            </h1>
            <p
              class="mt-1 text-xs text-base-content/70"
              data-testid="space-share-about"
            >
              {{ aboutText }}
              <UiLocalDate :value="data.sharedAt" />
            </p>
          </div>
          <UiButton
            v-if="data.chatSlug"
            :to="`/chats/${data.chatSlug}`"
            text="Open my chat"
            icon-name="lucide:message-circle"
            size="sm"
            normal-case
            class="hitslop shrink-0 max-md:btn-block max-md:w-full"
            data-testid="space-share-open-own"
          />
          <UiButton
            v-else
            text="Continue in my copy"
            icon-name="lucide:git-fork"
            size="sm"
            normal-case
            class="hitslop shrink-0 max-md:btn-block max-md:w-full"
            :disabled="isCopying"
            data-testid="space-share-copy"
            @click="copy(data.slug)"
          />
        </div>
      </UiBubble>
    </div>
    <ChatSharedMessages
      v-model:selected-message-id="selectedMessageId"
      :messages="data.messages"
      :share-slug="data.slug"
      artifact-source="space-share"
      :author-name="data.authorName"
      :author-image="null"
      :show-metadata="false"
      :show-branch="!data.chatSlug"
      @branch="copy(data.slug, $event)"
    />
  </ChatContainer>
</template>

<script setup lang="ts">
import type { SharedSpacePage } from '#shared/types/space-sharing.d'

definePageMeta({
  auth: {
    only: 'user',
  },
  layout: 'shared',
})

const route = useRoute('chats-shared-share')

const shareSlug = computed<string>(() => route.params.share)

const { data, error } = await useFetch<SharedSpacePage>(
  () => `/api/v1/space-shares/${encodeURIComponent(shareSlug.value)}`,
  { key: computed(() => `space-share:${shareSlug.value}`) },
)

if (import.meta.server) {
  const event = useRequestEvent()

  if (event && !data.value) {
    setResponseStatus(event, error.value?.statusCode ?? 404)
  }
}

await useSpace().followSpace(data.value?.organizationId)

useSeoMeta({
  title: () => data.value?.title || 'Shared with me',
})

const { isCopying, copy } = useSpaceShareCopy()

const selectedMessageId = shallowRef<string | null>(null)

const isOwn = computed<boolean>(() => {
  return data.value?.kind === 'chat'
    ? data.value.chatSlug !== null
    : Boolean(data.value?.isOwn)
})

const aboutText = computed<string>(() => {
  if (isOwn.value) {
    return 'This is what others see. You shared it on'
  }

  const { kind, authorName } = data.value ?? {}

  return `${authorName} shares this ${kind} as it was on`
})
</script>
