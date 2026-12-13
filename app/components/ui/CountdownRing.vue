<template>
  <span
    class="relative inline-flex shrink-0 items-center justify-center"
    :style="{ width: `${ringSize}px`, height: `${ringSize}px` }"
    aria-hidden="true"
    data-testid="countdown-ring"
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
        stroke-opacity="0.2"
        :stroke-width="STROKE_WIDTH"
      />
      <circle
        class="countdown-ring__progress motion-reduce:animate-none"
        :cx="ringSize / 2"
        :cy="ringSize / 2"
        :r="ringRadius"
        fill="none"
        stroke="currentColor"
        :stroke-width="STROKE_WIDTH"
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
      class="countdown-ring__number relative font-semibold leading-none
        tabular-nums motion-reduce:animate-none"
      :style="{ fontSize: `${numberSize}px` }"
    >
      {{ secondsLeft }}
    </span>
  </span>
</template>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  secondsLeft: number
  seconds: number
  size?: 'sm' | 'md'
}>(), {
  size: 'md',
})

const STROKE_WIDTH = 1.5

const ringSize = computed<number>(() => {
  return props.size === 'sm' ? 18 : 22
})

const numberSize = computed<number>(() => {
  return props.size === 'sm' ? 9 : 11
})

const ringRadius = computed<number>(() => {
  return ringSize.value / 2 - STROKE_WIDTH
})

const ringLength = computed<number>(() => {
  return 2 * Math.PI * ringRadius.value
})
</script>

<style scoped>
.countdown-ring__progress {
  stroke-dashoffset: 0;
  animation-name: countdown-ring;
  animation-timing-function: linear;
  animation-fill-mode: forwards;
}

.countdown-ring__number {
  animation: countdown-tick 0.3s ease-out;
}

@keyframes countdown-ring {
  to {
    stroke-dashoffset: var(--countdown-ring-length);
  }
}

@keyframes countdown-tick {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}
</style>
