<template>
  <div class="grid gap-4">
    <div
      class="mx-auto w-full max-w-sm touch-none select-none p-4
        pointer-coarse:p-6"
      :class="isPanning ? 'cursor-grabbing' : 'cursor-grab'"
      data-testid="profile-photo-crop-stage"
      @pointerdown="onStagePointerDown"
      @wheel.prevent="onWheel"
    >
      <div
        ref="stage"
        class="relative mx-auto"
        :style="stageStyle"
      >
        <div
          class="absolute inset-0 overflow-hidden bg-base-300"
          aria-hidden="true"
        >
          <img
            :src="imageUrl"
            alt=""
            draggable="false"
            class="pointer-events-none absolute max-w-none"
            :style="imageStyle"
          >
          <div
            class="pointer-events-none absolute"
            :style="shadeStyle"
          />
        </div>
        <div
          class="js-profile-photo-crop-box absolute cursor-move outline-none
            focus-visible:ring-2 focus-visible:ring-primary"
          :style="boxStyle"
          tabindex="0"
          role="slider"
          aria-label="Photo crop area. Use the arrow keys to move it."
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(cropPercent)"
          :aria-valuetext="`${Math.round(cropPercent)}% of the photo`"
          data-testid="profile-photo-crop-box"
          @pointerdown.stop="onBoxPointerDown($event, null)"
          @keydown="onBoxKeydown"
        >
          <div
            v-if="shape === 'circle'"
            class="pointer-events-none absolute inset-0 rounded-full border-2
              border-white/90"
            aria-hidden="true"
          />
          <div
            class="pointer-events-none absolute inset-0 border border-white/70"
            aria-hidden="true"
          />
          <span
            v-for="handle in handles"
            :key="handle"
            class="absolute flex size-7 -translate-1/2 items-center
              justify-center pointer-coarse:size-12"
            :class="HANDLE_CLASSES[handle]"
            :data-testid="`profile-photo-crop-handle-${handle}`"
            aria-hidden="true"
            @pointerdown.stop="onBoxPointerDown($event, handle)"
          >
            <span
              class="block rounded-full bg-white shadow ring-2 ring-accent"
              :class="handle.includes('-') ? 'size-3.5' : 'size-2.5'"
            />
          </span>
        </div>
      </div>
    </div>
    <div class="mx-auto flex w-full max-w-sm items-center gap-4">
      <button
        v-tooltip="'Zoom out'"
        type="button"
        class="btn btn-sm btn-circle btn-ghost hitslop"
        aria-label="Zoom out"
        data-testid="profile-photo-zoom-out"
        :disabled="view.zoom <= AVATAR_CROP_MIN_ZOOM"
        @click="zoomBy(-ZOOM_STEP)"
      >
        <Icon name="lucide:zoom-out" size="16" />
      </button>
      <input
        type="range"
        class="range range-xs range-accent min-w-0 grow"
        :min="AVATAR_CROP_MIN_ZOOM"
        :max="AVATAR_CROP_MAX_ZOOM"
        step="0.01"
        :value="view.zoom"
        aria-label="Zoom"
        data-testid="profile-photo-zoom"
        @input="onZoomInput"
      >
      <button
        v-tooltip="'Zoom in'"
        type="button"
        class="btn btn-sm btn-circle btn-ghost hitslop"
        aria-label="Zoom in"
        data-testid="profile-photo-zoom-in"
        :disabled="view.zoom >= AVATAR_CROP_MAX_ZOOM"
        @click="zoomBy(ZOOM_STEP)"
      >
        <Icon name="lucide:zoom-in" size="16" />
      </button>
      <button
        v-tooltip="'Full photo'"
        type="button"
        class="btn btn-sm btn-circle btn-ghost hitslop"
        aria-label="Select the full photo"
        data-testid="profile-photo-crop-full"
        :disabled="isFullPhoto"
        @click="selectFullPhoto"
      >
        <Icon name="lucide:maximize" size="16" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  AVATAR_CROP_CORNER_HANDLES,
  AVATAR_CROP_HANDLES,
  AVATAR_CROP_MAX_ZOOM,
  AVATAR_CROP_MIN_STAGE_SIZE,
  AVATAR_CROP_MIN_TOUCH_STAGE_SIZE,
  AVATAR_CROP_MIN_ZOOM,
  clampCrop,
  clampView,
  createInitialCrop,
  createInitialView,
  getViewScale,
  getVisibleBounds,
  imageToStage,
  moveCrop,
  resizeCrop,
  zoomCrop,
  zoomViewAt,
} from '~/utils/avatar-crop'
import type {
  AvatarCropHandle,
  AvatarCropSize,
  AvatarCropSquare,
  AvatarCropView,
} from '~/utils/avatar-crop'

const props = withDefaults(defineProps<{
  imageUrl: string
  imageSize: AvatarCropSize
  /** How the picture is shown later. A circle gets a guide ring. */
  shape?: 'circle' | 'square'
}>(), {
  shape: 'circle',
})

const crop = defineModel<AvatarCropSquare>('crop', { required: true })

const ZOOM_STEP = 0.25
const STAGE_MAX_HEIGHT_REM = 22
const STAGE_MIN_ASPECT = 9 / 16
const STAGE_MAX_ASPECT = 16 / 9
const KEYBOARD_STEP_PX = 8

const HANDLE_CLASSES: Record<AvatarCropHandle, string> = {
  'top-left': 'left-0 top-0 cursor-nwse-resize',
  'top': 'left-1/2 top-0 cursor-ns-resize',
  'top-right': 'left-full top-0 cursor-nesw-resize',
  'right': 'left-full top-1/2 cursor-ew-resize',
  'bottom-right': 'left-full top-full cursor-nwse-resize',
  'bottom': 'left-1/2 top-full cursor-ns-resize',
  'bottom-left': 'left-0 top-full cursor-nesw-resize',
  'left': 'left-0 top-1/2 cursor-ew-resize',
}

const stageElement = useTemplateRef<HTMLDivElement>('stage')
const { width: stageWidth, height: stageHeight } = useElementSize(
  stageElement,
)

const view = ref<AvatarCropView>(createInitialView(props.imageSize))
const isPanning = shallowRef<boolean>(false)

const stageStyle = computed(() => {
  const { width, height } = props.imageSize
  const aspect = width && height
    ? Math.min(Math.max(width / height, STAGE_MIN_ASPECT), STAGE_MAX_ASPECT)
    : 1

  return {
    aspectRatio: String(aspect),
    width: `min(100%, ${STAGE_MAX_HEIGHT_REM * aspect}rem)`,
  }
})

const stageSize = computed<AvatarCropSize>(() => {
  return {
    width: stageWidth.value || 1,
    height: stageHeight.value || 1,
  }
})

const scale = computed<number>(() => {
  return getViewScale(props.imageSize, stageSize.value, view.value.zoom)
})

const isCoarsePointer = useMediaQuery('(pointer: coarse)')

const handles = computed<readonly AvatarCropHandle[]>(() => {
  return isCoarsePointer.value
    ? AVATAR_CROP_CORNER_HANDLES
    : AVATAR_CROP_HANDLES
})

const minCropSize = computed<number>(() => {
  const minStageSize = isCoarsePointer.value
    ? AVATAR_CROP_MIN_TOUCH_STAGE_SIZE
    : AVATAR_CROP_MIN_STAGE_SIZE

  return minStageSize / scale.value
})

const visibleBounds = computed(() => {
  return getVisibleBounds(props.imageSize, stageSize.value, view.value)
})

const cropPercent = computed<number>(() => {
  const shortSide = Math.min(props.imageSize.width, props.imageSize.height)

  return shortSide ? (crop.value.size / shortSide) * 100 : 0
})

const imageStyle = computed(() => {
  const topLeft = imageToStage(props.imageSize, stageSize.value, view.value, {
    x: 0,
    y: 0,
  })

  return {
    left: `${topLeft.x}px`,
    top: `${topLeft.y}px`,
    width: `${props.imageSize.width * scale.value}px`,
    height: `${props.imageSize.height * scale.value}px`,
  }
})

const boxStyle = computed(() => {
  const topLeft = imageToStage(props.imageSize, stageSize.value, view.value, {
    x: crop.value.x,
    y: crop.value.y,
  })
  const size = crop.value.size * scale.value

  return {
    left: `${topLeft.x}px`,
    top: `${topLeft.y}px`,
    width: `${size}px`,
    height: `${size}px`,
  }
})

const shadeStyle = computed(() => {
  return {
    ...boxStyle.value,
    boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.55)',
  }
})

const isFullPhoto = computed<boolean>(() => {
  const full = createInitialCrop(props.imageSize)

  return view.value.zoom <= AVATAR_CROP_MIN_ZOOM
    && Math.abs(crop.value.size - full.size) < 0.5
    && Math.abs(crop.value.x - full.x) < 0.5
    && Math.abs(crop.value.y - full.y) < 0.5
})

function selectFullPhoto() {
  view.value = clampView(
    props.imageSize,
    stageSize.value,
    createInitialView(props.imageSize),
  )
  crop.value = createInitialCrop(props.imageSize)
}

function fitCropToView() {
  crop.value = clampCrop(crop.value, visibleBounds.value, minCropSize.value)
}

function setView(next: AvatarCropView) {
  view.value = clampView(props.imageSize, stageSize.value, next)
  fitCropToView()
}

function getCropCenterOnStage() {
  return imageToStage(props.imageSize, stageSize.value, view.value, {
    x: crop.value.x + crop.value.size / 2,
    y: crop.value.y + crop.value.size / 2,
  })
}

function zoomTo(zoom: number, stagePoint = getCropCenterOnStage()) {
  const previousScale = scale.value

  view.value = zoomViewAt(
    props.imageSize,
    stageSize.value,
    view.value,
    zoom,
    stagePoint,
  )
  crop.value = zoomCrop(
    crop.value,
    previousScale,
    scale.value,
    visibleBounds.value,
    minCropSize.value,
  )
}

function zoomBy(step: number) {
  zoomTo(view.value.zoom + step)
}

function onZoomInput(event: Event) {
  zoomTo(Number((event.target as HTMLInputElement).value))
}

function getStagePoint(event: { clientX: number, clientY: number }) {
  const rect = stageElement.value?.getBoundingClientRect()

  return {
    x: event.clientX - (rect?.left ?? 0),
    y: event.clientY - (rect?.top ?? 0),
  }
}

function onWheel(event: WheelEvent) {
  const factor = Math.exp(-event.deltaY * 0.002)

  zoomTo(view.value.zoom * factor, getStagePoint(event))
}

type DragMode
  = | { kind: 'move' }
    | { kind: 'resize', handle: AvatarCropHandle }
    | { kind: 'pan' }

interface ActivePointer {
  x: number
  y: number
}

const pointers = new Map<number, ActivePointer>()
let dragMode: DragMode | null = null
let pinchDistance: number | null = null
let pinchZoom = AVATAR_CROP_MIN_ZOOM

function getPinchState() {
  const [first, second] = [...pointers.values()]

  if (!first || !second) {
    return null
  }

  return {
    distance: Math.hypot(second.x - first.x, second.y - first.y),
    center: getStagePoint({
      clientX: (first.x + second.x) / 2,
      clientY: (first.y + second.y) / 2,
    }),
  }
}

function startPointer(event: PointerEvent, mode: DragMode) {
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

  if (pointers.size === 2) {
    dragMode = null
    pinchDistance = getPinchState()?.distance ?? null
    pinchZoom = view.value.zoom
  } else if (pointers.size === 1) {
    dragMode = mode
    isPanning.value = mode.kind === 'pan'
  }

  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}

function onStagePointerDown(event: PointerEvent) {
  startPointer(event, { kind: 'pan' })
}

function onBoxPointerDown(
  event: PointerEvent,
  handle: AvatarCropHandle | null,
) {
  startPointer(event, handle ? { kind: 'resize', handle } : { kind: 'move' })
}

function onPointerMove(event: PointerEvent) {
  const previous = pointers.get(event.pointerId)

  if (!previous) {
    return
  }

  event.preventDefault()
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

  if (pointers.size >= 2) {
    const pinch = getPinchState()

    if (pinch && pinchDistance) {
      zoomTo(pinchZoom * (pinch.distance / pinchDistance), pinch.center)
    }

    return
  }

  const deltaX = (event.clientX - previous.x) / scale.value
  const deltaY = (event.clientY - previous.y) / scale.value

  if (!dragMode) {
    return
  }

  if (dragMode.kind === 'pan') {
    setView({
      ...view.value,
      centerX: view.value.centerX - deltaX,
      centerY: view.value.centerY - deltaY,
    })

    return
  }

  if (dragMode.kind === 'move') {
    crop.value = moveCrop(crop.value, deltaX, deltaY, visibleBounds.value)

    return
  }

  crop.value = resizeCrop(
    crop.value,
    dragMode.handle,
    deltaX,
    deltaY,
    visibleBounds.value,
    minCropSize.value,
  )
}

function onPointerUp(event: PointerEvent) {
  pointers.delete(event.pointerId)

  if (pointers.size < 2) {
    pinchDistance = null
  }

  if (pointers.size > 0) {
    return
  }

  dragMode = null
  isPanning.value = false
  removeWindowListeners()
}

function removeWindowListeners() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
}

const KEY_DIRECTIONS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

function onBoxKeydown(event: KeyboardEvent) {
  if (event.key === '+' || event.key === '=') {
    event.preventDefault()
    zoomBy(ZOOM_STEP)

    return
  }

  if (event.key === '-') {
    event.preventDefault()
    zoomBy(-ZOOM_STEP)

    return
  }

  const direction = KEY_DIRECTIONS[event.key]

  if (!direction) {
    return
  }

  event.preventDefault()

  const step = (event.shiftKey ? KEYBOARD_STEP_PX * 4 : KEYBOARD_STEP_PX)
    / scale.value

  crop.value = moveCrop(
    crop.value,
    direction[0] * step,
    direction[1] * step,
    visibleBounds.value,
  )
}

onMounted(() => {
  if (!crop.value.size) {
    crop.value = createInitialCrop(props.imageSize)
  }
})

watch(stageSize, () => {
  setView(view.value)
})

onBeforeUnmount(() => {
  removeWindowListeners()
})
</script>
