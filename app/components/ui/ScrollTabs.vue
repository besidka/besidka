<template>
  <component
    :is="as"
    class="tabs tabs-box w-full shrink-0 overflow-hidden p-0"
    :class="SIZE_CLASSES[size]"
  >
    <div
      ref="row"
      class="tabs tabs-box scroll-row w-full bg-transparent shadow-none *:grow *:shrink-0 *:flex-nowrap *:whitespace-nowrap pointer-coarse:*:min-h-12 pointer-coarse:*:min-w-12"
      :class="SIZE_CLASSES[size]"
      data-testid="scroll-tabs-row"
    >
      <slot />
    </div>
  </component>
</template>

<script setup lang="ts">
/**
 * One row of box tabs that scrolls sideways when it does not fit a phone. An
 * edge fades while more tabs follow, every tab is 48 px on a touch screen and
 * the open tab moves into view, also after a tab is added later or the phone is
 * turned. The slot holds only `.tab` elements: links with `tab-active` on the
 * open one, or radio inputs.
 */
const SIZE_CLASSES = {
  sm: 'tabs-sm',
  fluid: 'max-xs:tabs-xs xs:tabs-sm',
}

const props = withDefaults(defineProps<{
  /** Any value that changes together with the open tab. */
  active: string
  as?: 'div' | 'nav'
  size?: keyof typeof SIZE_CLASSES
}>(), {
  as: 'div',
  size: 'sm',
})

const tabsRow = useTemplateRef<HTMLElement>('row')

/** Moves only the row, `scrollIntoView` could move the page too. */
function showActiveTab() {
  const row = tabsRow.value
  const tab = row?.querySelector<HTMLElement>('.tab-active, .tab:checked')

  if (!row || !tab) {
    return
  }

  const rowRect = row.getBoundingClientRect()
  const tabRect = tab.getBoundingClientRect()

  row.scrollLeft += tabRect.left + tabRect.width / 2
    - rowRect.left - rowRect.width / 2
}

onMounted(showActiveTab)
watch(() => props.active, showActiveTab, { flush: 'post' })
useMutationObserver(tabsRow, showActiveTab, { childList: true })
useResizeObserver(tabsRow, showActiveTab)
</script>
