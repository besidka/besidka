<template>
  <button
    type="button"
    class="btn btn-sm btn-ghost btn-ghost-legacy hitslop max-w-full font-normal normal-case"
    aria-haspopup="dialog"
    :aria-label="`Space: ${spaceName}. Change the space`"
    data-testid="space-badge"
    @click="isOpen = true"
  >
    <Icon
      :name="organization ? 'lucide:building-2' : 'lucide:user-round'"
      size="14"
      class="shrink-0"
      aria-hidden="true"
    />
    <span class="truncate">{{ spaceName }}</span>
    <Icon
      name="lucide:chevrons-up-down"
      size="14"
      class="shrink-0 opacity-70"
      aria-hidden="true"
    />
  </button>
</template>
<script setup lang="ts">
const { organization, spaceName } = useSpace()
const { isOpen } = useSpaceModal()
</script>
