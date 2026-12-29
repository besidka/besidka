<template>
  <SidebarMenuItem
    class="col-span-2 bg-base-content/5"
    aria-haspopup="dialog"
    data-testid="sidebar-space"
    @click="isOpen = true"
  >
    <template #icon>
      <SpaceMark
        v-if="organization?.logoUrl"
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
    <span class="flex min-w-0 grow flex-col">
      <span class="text-xs font-medium text-base-content/70">Space</span>
      <span class="truncate">{{ spaceName }}</span>
    </span>
    <Icon
      name="lucide:chevrons-up-down"
      size="16"
      class="shrink-0 opacity-70"
      aria-hidden="true"
    />
  </SidebarMenuItem>
</template>
<script setup lang="ts">
const { organization, spaceName } = useSpace()
const { isOpen } = useSpaceModal()
</script>
