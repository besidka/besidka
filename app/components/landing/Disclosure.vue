<template>
  <details
    class="group rounded-2xl bg-base-100/50 open:bg-base-100/70
      transition-colors"
  >
    <summary
      class="flex items-center justify-between gap-4 px-4 py-3
        cursor-pointer list-none text-base font-medium
        text-base-content select-none rounded-2xl
        focus-visible:outline-2 focus-visible:outline-primary
        focus-visible:outline-offset-2"
    >
      <span>{{ label }}</span>
      <Icon
        name="lucide:chevron-down"
        class="w-4 h-4 shrink-0 text-base-content/40
          transition-transform group-open:rotate-180"
        aria-hidden="true"
      />
    </summary>
    <div class="px-4 pb-4 pt-1">
      <slot />
    </div>
  </details>
</template>

<script setup lang="ts">
defineProps<{
  label: string
}>()
</script>
