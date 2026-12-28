<template>
  <SpaceNotShared
    v-if="!data"
    title="This is not in the project any more"
    text="Somebody deleted it, or the project is not shared with you."
    link-text="Projects"
    link-to="/chats/projects"
  />
  <ChatContainer
    v-else
    class="z-30 !gap-0 pb-16"
  >
    <div class="w-screen sm:w-4xl sm:max-w-chat-column mx-auto px-4 sm:px-24">
      <SpaceItemView
        :title="data.title"
        :content="data.content"
        artifact-source="project-item"
        can-copy
        :is-copying="isCopying"
        @copy="copyProjectItem(data.id)"
      >
        <template #about>
          <template v-if="data.addedByName">
            {{ data.addedByName }} added it to
          </template>
          <template v-else>
            In
          </template>
          <NuxtLink
            :to="`/chats/projects/${data.projectId}`"
            class="link link-hover"
            data-testid="project-item-project"
          >
            {{ data.projectName }}
          </NuxtLink>,
          updated
          <UiLocalDate :value="data.updatedAt" />
        </template>
      </SpaceItemView>
    </div>
  </ChatContainer>
</template>

<script setup lang="ts">
import type { ProjectItemPage } from '#shared/types/space-sharing.d'

definePageMeta({
  auth: {
    only: 'user',
  },
  layout: 'shared',
})

const route = useRoute('chats-projects-items-item')

const itemId = computed<string>(() => route.params.item)

const { data, error } = await useFetch<ProjectItemPage>(
  () => `/api/v1/project-items/${encodeURIComponent(itemId.value)}`,
  { key: computed(() => `project-item:${itemId.value}`) },
)

if (import.meta.server) {
  const event = useRequestEvent()

  if (event && !data.value) {
    setResponseStatus(event, error.value?.statusCode ?? 404)
  }
}

await useSpace().followSpace(data.value?.organizationId)

useSeoMeta({
  title: () => data.value?.title || 'Project',
})

const { isCopying, copyProjectItem } = useSpaceShareCopy()
</script>
