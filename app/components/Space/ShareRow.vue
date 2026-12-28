<template>
  <li
    class="list-row items-center gap-3 py-3 sm:py-2"
    data-testid="space-share-row"
  >
    <div class="list-col-grow flex-1 min-w-0">
      <NuxtLink
        :to="getSpaceSharePath(share.slug)"
        class="link no-underline rounded-box block w-full truncate py-1 font-medium"
        data-testid="space-share-row-open"
      >
        {{ share.title || 'New chat' }}
      </NuxtLink>
      <div
        class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70"
      >
        <span
          v-if="share.chatSlug"
          class="badge badge-soft badge-sm"
          data-testid="space-share-row-audience"
        >
          {{ SPACE_SHARE_AUDIENCE_LABELS[share.audience] }}
        </span>
        <span
          v-else
          data-testid="space-share-row-author"
        >
          {{ share.authorName }}
        </span>
        <UiLocalDate :value="share.sharedAt" />
      </div>
    </div>
    <button
      v-if="share.chatSlug"
      type="button"
      class="btn btn-ghost btn-sm hitslop pointer-coarse:min-h-12"
      :aria-label="`Manage who can read ${share.title || 'this chat'}`"
      data-testid="space-share-row-manage"
      @click="emit('manage', share.chatSlug)"
    >
      Manage
    </button>
  </li>
</template>

<script setup lang="ts">
import type { SpaceShareSummary } from '#shared/types/space-sharing.d'
import { SPACE_SHARE_AUDIENCE_LABELS } from '#shared/utils/space-sharing'

defineProps<{
  share: SpaceShareSummary
}>()

const emit = defineEmits<{
  manage: [chatSlug: string]
}>()
</script>
