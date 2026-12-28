<template>
  <div
    v-if="organization && !hasModelKey && !hasFreeChatModel"
    class="mx-auto w-screen px-4 sm:w-4xl sm:max-w-chat-column sm:px-24"
  >
    <div
      role="status"
      class="alert alert-soft alert-info flex flex-wrap items-center justify-between gap-3"
      data-testid="space-keys-notice"
    >
      <span class="min-w-0 wrap-anywhere">
        {{ organization.name }} {{ reason }}, so chats here cannot get an
        answer. {{ advice }}
      </span>
      <div class="flex flex-wrap items-center gap-3">
        <UiButton
          v-if="actionPath"
          :to="actionPath"
          :text="areModelKeysOff ? 'Open features' : 'Add a key'"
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
const { hasModelKey, areModelKeysOff } = useUserKeys()
const { hasFreeChatModel } = useFreeAccess()
const { getKeyAdder, getKeysPath, getFeaturesPath } = useKeyAccess()

const actionPath = computed<string | null>(() => {
  return areModelKeysOff.value ? getFeaturesPath() : getKeysPath()
})

const reason = computed<string>(() => {
  return areModelKeysOff.value
    ? 'turned off every provider that has an API key'
    : 'has no API key for a model yet'
})

const advice = computed<string>(() => {
  if (areModelKeysOff.value) {
    return actionPath.value
      ? 'Turn one on for all members.'
      : 'Ask an owner or admin to turn one on.'
  }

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
