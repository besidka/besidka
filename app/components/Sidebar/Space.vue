<template>
  <UiButton
    ghost
    circle
    :icon-only="true"
    :title="`Space: ${spaceName}`"
    tooltip-position="left"
    :class="{ 'btn-active': isOpen }"
    aria-haspopup="dialog"
    data-testid="sidebar-space"
    @click="isOpen = true"
  >
    <template #icon>
      <SpaceMark
        v-if="organization"
        :logo-url="organization.logoUrl"
        :is-personal="false"
      />
      <Icon
        v-else
        name="lucide:layers"
        size="20"
        class="shrink-0"
        aria-hidden="true"
      />
    </template>
  </UiButton>
</template>
<script setup lang="ts">
const { organization, spaceName } = useSpace()
const { isOpen } = useSpaceModal()
</script>
