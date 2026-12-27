<template>
  <div
    role="alert"
    class="alert alert-error alert-soft"
    data-testid="organization-load-error"
  >
    <Icon
      name="lucide:circle-alert"
      size="16"
      class="shrink-0"
      aria-hidden="true"
    />
    <span>{{ message }}</span>
    <UiButton
      text="Retry"
      size="sm"
      mode="default"
      outline
      normal-case
      class="hitslop"
      @click="emit('retry')"
    />
  </div>
</template>
<script setup lang="ts">
defineProps<{
  message: string
}>()

const emit = defineEmits<{
  retry: []
}>()
</script>
