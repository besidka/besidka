<template>
  <span class="wrap-anywhere">{{ parts.local }}<wbr>{{ parts.domain }}</span>
</template>
<script setup lang="ts">
const props = defineProps<{
  email: string
}>()

const parts = computed(() => {
  return splitEmailForWrap(props.email)
})
</script>
