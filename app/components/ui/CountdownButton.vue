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
      <span
        class="relative inline-flex shrink-0 items-center justify-center"
        :style="{ width: `${ringSize}px`, height: `${ringSize}px` }"
        aria-hidden="true"
      >
        <svg
          :width="ringSize"
          :height="ringSize"
          :viewBox="`0 0 ${ringSize} ${ringSize}`"
          class="absolute inset-0 -rotate-90"
        >
          <circle
            :cx="ringSize / 2"
            :cy="ringSize / 2"
            :r="ringRadius"
            fill="none"
            stroke="currentColor"
            stroke-opacity="0.25"
            stroke-width="2"
          />
          <circle
            class="countdown-button__ring motion-reduce:animate-none"
            :cx="ringSize / 2"
            :cy="ringSize / 2"
            :r="ringRadius"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            :stroke-dasharray="ringLength"
            :style="{
              '--countdown-ring-length': `${ringLength}`,
              'animationDuration': `${seconds}s`,
            }"
          />
        </svg>
        <span
          :key="secondsLeft"
          class="countdown-button__number relative text-[0.625rem] font-bold
            leading-none tabular-nums motion-reduce:animate-none"
        >
          {{ secondsLeft }}
        </span>
      </span>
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
const { hapticWarning, hapticLight } = useHaptics()

const isCounting = shallowRef<boolean>(false)
const secondsLeft = shallowRef<number>(props.seconds)
const announcement = shallowRef<string>('')
const lockedWidth = shallowRef<number>(0)

let tickTimer: ReturnType<typeof setInterval> | null = null
let endTimer: ReturnType<typeof setTimeout> | null = null

const ringSize = computed<number>(() => {
  return props.size === 'xs' || props.size === 'sm' ? 16 : 20
})

const ringRadius = computed<number>(() => {
  return ringSize.value / 2 - 1.5
})

const ringLength = computed<number>(() => {
  return 2 * Math.PI * ringRadius.value
})

const activeLabel = computed<string>(() => {
  return `${props.actionText} in ${secondsLeft.value}. `
    + `Press again to ${props.cancelText.toLowerCase()}.`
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

function clearTimers() {
  if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }

  if (endTimer) {
    clearTimeout(endTimer)
    endTimer = null
  }
}

function getButtonElement(): HTMLElement | null {
  const root = button.value?.$el

  return root?.querySelector?.('button') ?? null
}

function start() {
  const element = getButtonElement()

  lockedWidth.value = element?.offsetWidth ?? 0
  secondsLeft.value = props.seconds
  isCounting.value = true
  announcement.value = `${props.actionText} in ${props.seconds} seconds. `
    + `Press the button again to ${props.cancelText.toLowerCase()}.`
  hapticWarning()
  emit('start')

  tickTimer = setInterval(() => {
    secondsLeft.value = Math.max(secondsLeft.value - 1, 1)
  }, 1000)
  endTimer = setTimeout(finish, props.seconds * 1000)
}

function reset() {
  clearTimers()
  isCounting.value = false
  secondsLeft.value = props.seconds
  lockedWidth.value = 0
}

function cancel() {
  if (!isCounting.value) {
    return
  }

  reset()
  announcement.value = 'Canceled.'
  hapticLight()
  emit('cancel')
}

function finish() {
  reset()
  announcement.value = `${props.actionText}.`
  emit('confirm')
}

async function onClick() {
  if (props.disabled) {
    return
  }

  if (isCounting.value) {
    cancel()
  } else {
    start()
  }

  await nextTick()
  button.value?.focus()
}

function onEscape(event: KeyboardEvent) {
  if (!isCounting.value) {
    return
  }

  event.preventDefault()
  event.stopPropagation()
  cancel()
}

watch(() => props.disabled, (disabled) => {
  if (disabled) {
    reset()
  }
})

onBeforeUnmount(() => {
  clearTimers()
})

defineExpose({
  cancel,
  isCounting,
})
</script>

<style scoped>
.countdown-button__ring {
  stroke-dashoffset: 0;
  animation-name: countdown-ring;
  animation-timing-function: linear;
  animation-fill-mode: forwards;
}

.countdown-button__number {
  animation: countdown-tick 1s ease-out;
}

@keyframes countdown-ring {
  to {
    stroke-dashoffset: var(--countdown-ring-length);
  }
}

@keyframes countdown-tick {
  from {
    opacity: 0.2;
    transform: scale(1.6);
  }

  to {
    opacity: 1;
    transform: scale(1);
  }
}
</style>
