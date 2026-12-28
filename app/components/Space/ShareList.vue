<template>
  <div
    v-if="error && !data"
    class="alert alert-error alert-soft items-start"
    role="alert"
    data-testid="space-shares-error"
  >
    <Icon
      name="lucide:circle-alert"
      size="18"
      class="shrink-0"
      aria-hidden="true"
    />
    <p class="grow font-medium">
      Couldn't load what is shared
    </p>
    <button
      type="button"
      class="btn btn-sm hitslop"
      data-testid="space-shares-retry"
      @click="refresh()"
    >
      Retry
    </button>
  </div>

  <div
    v-else-if="!data"
    class="flex flex-col gap-2"
    aria-hidden="true"
    data-testid="space-shares-skeleton"
  >
    <div
      v-for="index in SHARED_ARTIFACTS_SKELETON_ROWS"
      :key="index"
      class="flex items-center gap-3 rounded-box border border-base-200/70 px-3 py-3"
    >
      <div class="flex-1 space-y-2">
        <div class="skeleton skeleton--default h-4 w-2/3 rounded-full" />
        <div class="skeleton skeleton--default h-3 w-1/2 rounded-full" />
      </div>
    </div>
  </div>

  <ul
    v-else-if="items.length"
    class="list"
    data-testid="space-shares-list"
  >
    <SpaceShareRow
      v-for="share in items"
      :key="share.slug"
      :share="share"
      @manage="onManage"
    />
  </ul>

  <div
    v-else
    class="rounded-box border border-dashed border-base-300 px-6 py-12 text-center"
    data-testid="space-shares-empty"
  >
    <Icon
      name="lucide:share-2"
      size="40"
      class="mx-auto mb-3 opacity-60"
    />
    <p class="font-medium">
      {{ emptyState.title }}
    </p>
    <p class="mt-2 text-sm text-base-content/70">
      {{ emptyState.text }}
    </p>
  </div>

  <div
    v-if="hasMore"
    class="flex justify-center py-2"
  >
    <button
      type="button"
      class="btn btn-ghost btn-sm hitslop"
      :disabled="isLoadingMore"
      data-testid="space-shares-load-more"
      @click="loadMore"
    >
      <span
        v-if="isLoadingMore"
        class="loading loading-spinner loading-xs"
      />
      Load more
    </button>
  </div>
</template>

<script setup lang="ts">
import type { SpaceShareSummary } from '#shared/types/space-sharing.d'
import type { SpaceShareList } from '#shared/utils/space-sharing'

/** One tab of the page "Shared" in an organization. */
const props = defineProps<{
  list: SpaceShareList
}>()

const { organization } = useSpace()
const { isModalOpen, openShareModal } = useChatShare()
const {
  isOpen: isItemModalOpen,
  open: openItemShareModal,
} = useSpaceItemShareModal()
const {
  data, error, items, hasMore, isLoadingMore, refresh, loadMore,
} = useSpaceShares({ list: props.list })

const emptyState = computed<{ title: string, text: string }>(() => {
  return props.list === 'with-me'
    ? {
      title: 'Nothing is shared with you yet',
      text: `Chats, documents and artifacts that people of ${
        organization.value?.name
      } share with you appear here`,
    }
    : {
      title: 'You share nothing',
      text: 'Open the menu of a chat, a document or an artifact and choose '
        + 'Share to show it to colleagues',
    }
})

watch([isModalOpen, isItemModalOpen], async (windows) => {
  if (!windows.includes(true)) {
    await refresh()
  }
})

function onManage(share: SpaceShareSummary) {
  if (share.chatSlug) {
    openShareModal(share.chatSlug)

    return
  }

  if (share.kind !== 'chat' && share.itemId) {
    openItemShareModal({
      kind: share.kind,
      id: share.itemId,
      title: share.title,
    })
  }
}
</script>
