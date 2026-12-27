<template>
  <div
    v-if="organization"
    class="mx-auto w-screen px-4 sm:w-4xl sm:max-w-chat-column sm:px-24"
  >
    <div
      role="status"
      class="alert alert-soft alert-info flex flex-wrap items-center justify-between gap-3"
      data-testid="space-keys-notice"
    >
      <span class="min-w-0 wrap-anywhere">
        {{ organization.name }} has no API keys yet, so chats here cannot get
        an answer. Your own keys work only in your personal space.
      </span>
      <UiButton
        text="Go to personal space"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        :disabled="isSwitching"
        data-testid="space-keys-notice-switch"
        @click="switchSpace(null)"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
const { organization, isSwitching, switchSpace } = useSpace()
</script>
