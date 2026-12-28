<template>
  <div
    data-testid="space-share-not-found"
    class="
      relative z-30 grid place-items-center p-4
      min-h-[calc(100svh_-_2_*_var(--sat)_-_var(--sab))]
      max-sm:min-h-[calc(100svh_-_2_*_(var(--sat)_+_var(--sab))_-_6rem)]
    "
  >
    <div class="flex max-w-md flex-col items-center gap-3 text-center">
      <Icon
        name="lucide:link-2-off"
        size="32"
        class="text-base-content/60"
        aria-hidden="true"
      />
      <h1 class="text-xl font-bold">
        {{ title }}
      </h1>
      <p class="text-sm text-base-content/70">
        {{ text }}
      </p>
      <UiButton
        :to="linkTo"
        :text="linkText"
        normal-case
      />
    </div>
  </div>
</template>

<script setup lang="ts">
/** The same page for a wrong address and for one that is closed. */
defineProps<{
  title: string
  text: string
  linkText: string
  linkTo: string
}>()
</script>
