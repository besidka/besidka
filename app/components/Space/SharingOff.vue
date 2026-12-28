<template>
  <div
    role="note"
    class="alert alert-info alert-soft text-sm"
    data-testid="space-share-off"
  >
    <Icon name="lucide:info" size="16" />
    <span>
      Sharing is turned off in {{ organizationName }}. Only you can open this
      {{ noun }} until it is on again.
    </span>
  </div>
</template>

<script setup lang="ts">
import type { SpaceShareKind } from '#shared/utils/space-sharing'

/** The organization or the site turned sharing off. */
defineProps<{
  organizationName: string
  noun: SpaceShareKind
}>()
</script>
