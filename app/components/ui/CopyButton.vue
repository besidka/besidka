<template>
  <UiButton
    mode="accent"
    size="xs"
    class="hitslop"
    :icon-name="copied ? 'lucide:check' : 'lucide:copy'"
    :icon-size="14"
    :text="copied ? 'Copied' : text"
    @click="copy(value)"
  />
</template>

<script setup lang="ts">
const COPIED_RESET_MS = 2000

defineProps<{
  value: string
  text: string
}>()

const { copy, copied } = useClipboard({
  legacy: true,
  copiedDuring: COPIED_RESET_MS,
})
</script>
