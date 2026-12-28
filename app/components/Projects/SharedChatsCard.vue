<template>
  <UiBubble
    v-if="items.length"
    class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none"
    role="region"
    :aria-labelledby="headingId"
    data-testid="project-shared-chats"
  >
    <h2
      :id="headingId"
      class="text-sm font-semibold"
    >
      Shared with you
    </h2>
    <p class="mt-1 text-sm opacity-70">
      Chats, documents and artifacts that people of this project share with
      you. You can open them and make a copy of your own.
    </p>
    <ul class="list mt-2">
      <SpaceShareRow
        v-for="share in items"
        :key="share.slug"
        :share="share"
      />
    </ul>
    <div
      v-if="hasMore"
      class="flex justify-center py-2"
    >
      <button
        type="button"
        class="btn btn-ghost btn-sm hitslop"
        :disabled="isLoadingMore"
        data-testid="project-shared-chats-more"
        @click="loadMore"
      >
        Load more
      </button>
    </div>
  </UiBubble>
</template>

<script setup lang="ts">
/** Shown only when there is something in it. */
const props = defineProps<{
  projectId: string
}>()

const headingId = useId()
const { items, hasMore, isLoadingMore, loadMore } = useSpaceShares({
  list: 'with-me',
  projectId: props.projectId,
})
</script>
