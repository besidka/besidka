<template>
  <component
    :is="to ? NuxtLink : 'button'"
    v-tooltip="hint"
    v-bind="rootAttrs"
    class="flex w-full min-w-0 min-h-12 items-center rounded-2xl text-sm font-semibold leading-tight cursor-pointer transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50 not-aria-disabled:hover:bg-base-content/10 aria-[current=page]:bg-base-content/10"
    :class="{
      'justify-center gap-1.5 px-1': compact,
      'gap-3 px-3 text-left': !compact,
      'not-aria-disabled:hover:text-error': danger,
      'js-sidebar-menu-keep-open': keepOpen,
    }"
    @click="onClick"
  >
    <slot name="icon">
      <Icon
        :name="icon ?? ''"
        size="20"
        class="shrink-0"
      />
    </slot>
    <slot>
      <span class="min-w-0 wrap-anywhere">{{ label }}</span>
    </slot>
  </component>
</template>

<script setup lang="ts">
import { NuxtLink } from '#components'

const props = defineProps<{
  label?: string
  icon?: string
  to?: string
  /** For the last row of a card, where the items share one line. */
  compact?: boolean
  danger?: boolean
  disabled?: boolean
  /** A switch such as the theme leaves the menu open. */
  keepOpen?: boolean
  hint?: string
}>()

const emit = defineEmits<{
  click: [event: MouseEvent]
}>()

const rootAttrs = computed<Record<string, string | undefined>>(() => {
  return props.to
    ? { to: props.to }
    : {
      'type': 'button',
      'aria-disabled': props.disabled ? 'true' : undefined,
    }
})

function onClick(event: MouseEvent) {
  if (props.disabled) {
    return
  }

  emit('click', event)
}
</script>
