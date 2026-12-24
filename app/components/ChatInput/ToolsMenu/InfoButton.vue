<template>
  <button
    type="button"
    class="inline-flex items-center justify-center size-5 rounded-full text-base-content/60 hover:text-accent cursor-pointer before:absolute before:inset-y-0 before:w-12 before:content-['']"
    :aria-label="label"
    :aria-expanded="isOpen"
    :aria-controls="noteId"
    @click.prevent="emit('toggle')"
  >
    <Icon
      name="lucide:info"
      size="14"
    />
  </button>
</template>

<script setup lang="ts">
/**
 * The tap area is as high as the row, so it never reaches the next one. The
 * row must be `relative`, and this button must not be.
 */
defineProps<{
  label: string
  isOpen: boolean
  noteId: string
}>()

const emit = defineEmits<{
  toggle: []
}>()
</script>
