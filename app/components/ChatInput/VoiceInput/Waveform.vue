<template>
  <div
    class="flex h-6 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden"
    aria-hidden="true"
    data-testid="voice-input-waveform"
  >
    <span
      v-if="isReducedMotion"
      class="size-2 rounded-full bg-accent transition-opacity duration-200"
      :class="voice ? 'opacity-100' : 'opacity-30'"
    />
    <template v-else>
      <span
        v-for="index in barCount"
        :key="index"
        ref="bars"
        class="block h-full w-0.5 shrink-0 origin-center rounded-full bg-base-content/30 md:w-[3px]"
        :style="{ transform: 'scaleY(0.12)' }"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  active: boolean
  voice: boolean
  readLevel: () => { level: number, voice: boolean }
}>()

const isDesktopWidth = useMediaQuery('(min-width: 768px)')
const isReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const barCount = computed<number>(() => {
  return isDesktopWidth.value ? 40 : 24
})
const bars = useTemplateRef<HTMLSpanElement[]>('bars')

const FLAT_SCALE = 0.12
const FRAME_MS = 33

let frame = 0
let lastFrameAt = 0
let levels: { scale: number, voice: boolean }[] = []

function paint() {
  const elements = bars.value ?? []

  elements.forEach((element, index) => {
    const entry = levels[index]
    const scale = entry?.scale ?? FLAT_SCALE

    element.style.transform = `scaleY(${scale})`
    element.classList.toggle('bg-accent', entry?.voice === true)
    element.classList.toggle('bg-base-content/30', entry?.voice !== true)
  })
}

function tick(timestamp: number) {
  frame = requestAnimationFrame(tick)

  if (timestamp - lastFrameAt < FRAME_MS) {
    return
  }

  lastFrameAt = timestamp

  const { level, voice } = props.readLevel()

  levels = [
    ...levels,
    { scale: voice ? Math.max(FLAT_SCALE, level) : FLAT_SCALE, voice },
  ].slice(-barCount.value)

  const padding = barCount.value - levels.length

  if (padding > 0) {
    levels = [
      ...Array.from({ length: padding }, () => {
        return { scale: FLAT_SCALE, voice: false }
      }),
      ...levels,
    ]
  }

  paint()
}

function startLoop() {
  if (frame || isReducedMotion.value) {
    return
  }

  levels = []
  frame = requestAnimationFrame(tick)
}

function stopLoop() {
  if (frame) {
    cancelAnimationFrame(frame)
    frame = 0
  }
}

watch(() => props.active, (active) => {
  if (active) {
    startLoop()

    return
  }

  stopLoop()
}, { immediate: true, flush: 'post' })

onBeforeUnmount(stopLoop)
</script>
