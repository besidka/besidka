<template>
  <div
    class="grid duration-160 ease-out motion-reduce:transition-none"
    :class="isOpen
      ? 'grid-rows-[1fr] transition-[grid-template-rows]'
      : 'grid-rows-[0fr] invisible transition-[grid-template-rows,visibility]'"
    :inert="!isOpen"
    :data-open="isOpen"
  >
    <div
      ref="panel"
      class="min-h-0 overflow-hidden"
    >
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  isOpen: boolean
}>()

/**
 * `visibility` transitions only while the row closes. On open it must change
 * at once: a control inside can't take focus while it is still hidden, and
 * the Run code confirmation focuses "Turn on" in the same frame (BES-672).
 */
const panel = useTemplateRef<HTMLDivElement>('panel')

provideRevealScope(() => props.isOpen)

watch(() => props.isOpen, (isOpenNow) => {
  const element = panel.value
  const content = element?.closest(TOOLS_MENU_CONTENT_SELECTOR)

  if (
    isOpenNow
    || !element
    || !content
    || !element.contains(document.activeElement)
  ) {
    return
  }

  restoreToolsMenuFocus(content, { force: true, near: element })
}, { flush: 'pre' })
</script>
