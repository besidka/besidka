<template>
  <UiButton
    ref="button"
    v-bind="buttonProps"
    :class="{ 'countdown-button--active': isCounting }"
    :style="lockedWidth ? { minWidth: `${lockedWidth}px` } : undefined"
    :aria-label="isCounting ? activeLabel : text"
    :data-countdown-state="isCounting ? 'counting' : 'idle'"
    @click="onClick"
    @keydown.esc="onEscape"
  >
    <template
      v-if="isCounting"
      #icon
    >
      <UiCountdownRing
        :seconds-left="secondsLeft"
        :seconds="countdownSeconds"
        :size="size === 'xs' || size === 'sm' ? 'sm' : 'md'"
      />
    </template>
  </UiButton>
  <span
    class="sr-only"
    aria-live="assertive"
    role="status"
  >
    {{ announcement }}
  </span>
</template>

<script setup lang="ts">
import type { ButtonProps } from '~/types/button.d'

type CountdownButtonProps = Pick<
  ButtonProps,
  | 'mode'
  | 'size'
  | 'outline'
  | 'soft'
  | 'ghost'
  | 'ghostNew'
  | 'block'
  | 'normalCase'
  | 'iconName'
  | 'iconSize'
  | 'disabled'
> & {
  text: string
  /**
   * What happens when the countdown ends, for screen readers and the
   * button's label, for example "Deleting your photo".
   */
  actionText: string
  cancelText?: string
  seconds?: number
}

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(defineProps<CountdownButtonProps>(), {
  mode: 'error',
  size: undefined,
  iconSize: 20,
  normalCase: true,
  cancelText: 'Cancel',
  seconds: 5,
})

const emit = defineEmits<{
  confirm: []
  start: []
  cancel: []
}>()

const attrs = useAttrs()
const button = useTemplateRef<{ focus: () => void, $el?: HTMLElement }>(
  'button',
)

const lockedWidth = shallowRef<number>(0)

const {
  isCounting,
  secondsLeft,
  seconds: countdownSeconds,
  announcement,
  activeLabel,
  toggle,
  cancel,
  onEscape,
} = useCountdownConfirm({
  actionText: () => props.actionText,
  cancelText: () => props.cancelText,
  seconds: () => props.seconds,
  disabled: () => props.disabled,
  onStart() {
    lockedWidth.value = getButtonElement()?.offsetWidth ?? 0
    emit('start')
  },
  onCancel() {
    emit('cancel')
  },
  onConfirm() {
    emit('confirm')
  },
})

const buttonProps = computed(() => {
  return {
    ...attrs,
    mode: props.mode,
    size: props.size,
    outline: isCounting.value ? false : props.outline,
    soft: isCounting.value ? false : props.soft,
    ghost: isCounting.value ? false : props.ghost,
    ghostNew: isCounting.value ? false : props.ghostNew,
    block: props.block,
    normalCase: props.normalCase,
    iconName: isCounting.value ? undefined : props.iconName,
    iconSize: props.iconSize,
    disabled: props.disabled,
    text: isCounting.value ? props.cancelText : props.text,
  }
})

function getButtonElement(): HTMLElement | null {
  const root = button.value?.$el

  return root?.querySelector?.('button') ?? null
}

async function onClick() {
  if (props.disabled) {
    return
  }

  toggle()

  await nextTick()
  button.value?.focus()
}

watch(isCounting, (counting) => {
  if (!counting) {
    lockedWidth.value = 0
  }
})

defineExpose({
  cancel,
  isCounting,
})
</script>
