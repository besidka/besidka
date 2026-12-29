<template>
  <details
    ref="menu"
    name="sidebar-menu"
    class="group dropdown !static sm:-mx-2 sm:px-2"
    @toggle="onToggle"
  >
    <slot name="trigger" />
    <div
      v-if="hasOpened"
      ref="content"
      class="dropdown-content !z-[1] max-sm:inset-x-2 max-sm:bottom-full max-sm:pb-4 sm:right-full sm:top-1/2 sm:-translate-y-1/2 sm:pr-3 sm:w-[27rem]"
      @click="onContentClick"
    >
      <UiBubble
        class="!p-2 !rounded-3xl !bg-base-100 overflow-y-auto overscroll-contain max-h-[calc(100dvh-1rem)] max-sm:max-h-[calc(100dvh-8rem-var(--sab))]"
      >
        <div class="grid grid-cols-2 gap-x-1 gap-y-0.5">
          <slot />
        </div>
        <div
          class="mt-2 grid grid-flow-col auto-cols-auto gap-1 border-t border-base-content/10 pt-2"
        >
          <slot name="footer" />
        </div>
      </UiBubble>
    </div>
  </details>
</template>
<script setup lang="ts">
/** Time to cross the pill on a slant from the button to the card. */
const HOVER_CLOSE_DELAY_MS = 200

const { isDesktop } = useDevice()

const menu = useTemplateRef<HTMLDetailsElement>('menu')
const content = useTemplateRef<HTMLElement>('content')
const isHovered = useElementHover(menu, { delayLeave: HOVER_CLOSE_DELAY_MS })
const hasOpened = shallowRef<boolean>(false)

useDropdownKeyboard(menu)

function closeMenu() {
  if (menu.value?.open) {
    menu.value.open = false
  }
}

function onToggle() {
  if (menu.value?.open) {
    hasOpened.value = true
  }
}

/**
 * Focus goes back to the button first, so a window that the item opened can
 * return it there when it closes.
 */
function onContentClick(event: MouseEvent) {
  const item = event.target instanceof Element
    ? event.target.closest('a, button')
    : null

  if (
    !item
    || item.matches('.js-sidebar-menu-keep-open, [aria-disabled="true"]')
  ) {
    return
  }

  if (content.value?.contains(document.activeElement)) {
    menu.value?.querySelector('summary')?.focus()
  }

  closeMenu()
}

onClickOutside(menu, closeMenu)

onKeyStroke('Escape', closeMenu)

watch(isHovered, (hovered) => {
  if (!menu.value || !isDesktop) {
    return
  }

  menu.value.open = hovered
}, {
  immediate: false,
  flush: 'post',
})
</script>
