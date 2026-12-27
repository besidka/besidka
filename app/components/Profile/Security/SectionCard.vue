<template>
  <section
    class="bubble rounded-box p-6"
    :class="{ 'bg-error/10 border-error/35': danger }"
  >
    <h2
      class="inline-flex items-center gap-2 text-lg font-bold"
      :class="{ 'text-red-800 dark:text-error': danger }"
    >
      <slot name="icon" />
      {{ heading }}
    </h2>
    <p
      v-if="description"
      class="mt-2 text-sm wrap-anywhere text-base-content/70"
    >
      {{ description }}
    </p>
    <div class="mt-4">
      <slot />
    </div>
  </section>
</template>
<script setup lang="ts" vapor>
withDefaults(defineProps<{
  heading: string
  description?: string
  danger?: boolean
}>(), {
  danger: false,
})
</script>
