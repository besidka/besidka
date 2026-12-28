<template>
  <div
    v-if="!data"
    data-testid="space-share-not-found"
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
        This chat is not shared with you
      </h1>
      <p class="text-sm text-base-content/70">
        Its author may have stopped sharing it, or shares it with other people.
      </p>
      <UiButton
        :to="SHARED_HISTORY_PATH"
        text="Shared chats"
      />
    </div>
  </div>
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
import type { SharedSpaceChat } from '#shared/types/space-sharing.d'

definePageMeta({
  auth: {
    only: 'user',
  },
  layout: 'shared',
})

const route = useRoute('chats-shared-share')

const shareSlug = computed<string>(() => route.params.share)

const { data, error } = await useFetch<SharedSpaceChat>(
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
  title: () => data.value?.title || 'Shared chat',
})

const { isCopying, copy } = useSpaceShareCopy()

const selectedMessageId = shallowRef<string | null>(null)

const aboutText = computed<string>(() => {
  return data.value?.chatSlug
    ? 'This is what others see. You shared it on'
    : `${data.value?.authorName} shares this chat as it was on`
})
</script>
