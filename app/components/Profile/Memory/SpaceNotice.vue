<template>
  <div
    v-if="hasSpaces"
    role="status"
    class="alert alert-soft alert-info flex flex-wrap items-center justify-between gap-3"
    data-testid="memory-space-notice"
  >
    <span class="min-w-0 flex-1 basis-60 wrap-anywhere">{{ text }}</span>
    <UiButton
      text="Change space"
      size="sm"
      mode="default"
      outline
      normal-case
      class="hitslop"
      data-testid="memory-space-change"
      @click="isOpen = true"
    />
  </div>
</template>

<script setup lang="ts">
const { hasSpaces } = useSpace()
const { isOpen } = useSpaceModal()
const { organization, isOff } = useMemorySpace()

const text = computed<string>(() => {
  if (!organization.value) {
    return 'This is your personal memory. Your chats in an organization do '
      + 'not use it: you have a separate memory in each one. The settings '
      + 'below work in every space.'
  }

  const usage = isOff.value
    ? 'Memory is off there now, so your chats do not use it.'
    : 'Only your chats there use it.'

  return `This is your memory in ${organization.value.name}. ${usage} Nobody `
    + 'else can read it, not even the owners and admins. The settings below '
    + 'work in every space.'
})
</script>
