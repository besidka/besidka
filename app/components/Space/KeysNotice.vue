<template>
  <div
    v-if="organization && !hasModelKey"
    class="mx-auto w-screen px-4 sm:w-4xl sm:max-w-chat-column sm:px-24"
  >
    <div
      role="status"
      class="alert alert-soft alert-info flex flex-wrap items-center justify-between gap-3"
      data-testid="space-keys-notice"
    >
      <span class="min-w-0 wrap-anywhere">
        {{ organization.name }} has no API key for a model yet, so chats here
        cannot get an answer. {{ advice }}
      </span>
      <div class="flex flex-wrap items-center gap-3">
        <UiButton
          v-if="keysPath"
          :to="keysPath"
          text="Add a key"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          data-testid="space-keys-notice-add"
        />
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
  </div>
</template>
<script setup lang="ts">
const { organization, isSwitching, switchSpace } = useSpace()
const { hasModelKey } = useUserKeys()
const { getKeyAdder, getKeysPath } = useKeyAccess()

const keysPath = computed<string | null>(() => getKeysPath())

const advice = computed<string>(() => {
  switch (getKeyAdder()) {
    case 'organization':
      return 'Add one for all members.'
    case 'own':
      return 'You can use your own key here.'
    default:
      return 'Ask an owner or admin to add one.'
  }
})
</script>
