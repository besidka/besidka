<template>
  <div class="mb-2 self-end sm:self-center">
    <UiButton
      data-testid="scroll-to-bottom"
      circle
      icon-name="lucide:chevrons-down"
      icon-only
      title="Scroll to bottom"
      tooltip-position="top"
      class="opacity-50 sm:opacity-20 dark:sm:opacity-70 hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-300 [--depth:0]"
      @click="$nuxt.callHook('chat:scroll-to-bottom')"
    />
  </div>
</template>
