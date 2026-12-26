<template>
  <button
    ref="button"
    type="button"
    class="text-error"
    :class="{ 'bg-error/10': isCounting }"
    :disabled="disabled"
    :aria-label="isCounting ? activeLabel : text"
    :data-countdown-state="isCounting ? 'counting' : 'idle'"
    @click="onClick"
    @keydown.esc="onEscape"
  >
    <UiCountdownRing
      v-if="isCounting"
      :seconds-left="secondsLeft"
      :seconds="countdownSeconds"
      size="sm"
      class="-mx-0.5"
    />
    <Icon
      v-else
      :name="iconName"
      size="14"
    />
    {{ isCounting ? cancelText : text }}
  </button>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  text: string
  /**
   * What happens when the countdown ends, for screen readers and the row's
   * label, for example "Deleting version 2".
   */
  actionText: string
  iconName?: string
  disabled?: boolean
}>(), {
  iconName: 'lucide:trash-2',
})

/**
 * `announce` carries the text for the menu's assertive live region: a menu
 * row is an `li > button`, so the region has to live outside the list.
 */
const emit = defineEmits<{
  confirm: []
  start: []
  announce: [text: string]
}>()

const button = useTemplateRef<HTMLButtonElement>('button')

const {
  isCounting,
  secondsLeft,
  seconds: countdownSeconds,
  cancelText,
  announcement,
  activeLabel,
  toggle,
  cancel,
  reset,
  onEscape,
} = useCountdownConfirm({
  actionText: () => props.actionText,
  disabled: () => props.disabled,
  onStart() {
    emit('start')
  },
  onConfirm() {
    emit('confirm')
  },
})

async function onClick() {
  toggle()

  await nextTick()
  button.value?.focus()
}

watch(announcement, (text) => {
  emit('announce', text)
})

defineExpose({
  cancel,
  reset,
  isCounting,
})
</script>
