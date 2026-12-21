import Panzoom from '@panzoom/panzoom'
import type { PanzoomObject } from '@panzoom/panzoom'

const MIN_SCALE: number = 1
const MAX_SCALE: number = 5
const DOUBLE_TAP_SCALE: number = 2.5
const PINCH_STEP: number = 1
const WHEEL_SENSITIVITY: number = 0.002
const TRACKPAD_PINCH_SENSITIVITY: number = 0.01
const WHEEL_LINE_HEIGHT_PX: number = 16
const ZOOMED_SCALE_TOLERANCE: number = 0.01
const DOUBLE_TAP_MAX_INTERVAL_MS: number = 300
const DOUBLE_TAP_MAX_DISTANCE_PX: number = 25
const SWIPE_MIN_DISTANCE_PX: number = 40
const SWIPE_POINTER_TYPES: ReadonlySet<string> = new Set(['touch', 'pen'])

export type SwipeDirection = -1 | 0 | 1

export interface ZoomPointerEvent {
  pointerId: number
  pointerType: string
  button: number
  clientX: number
  clientY: number
  timeStamp: number
}

export interface ZoomWheelEvent {
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
}

interface TapRecord {
  pointerType: string
  clientX: number
  clientY: number
  timeStamp: number
}

interface SwipeStart {
  pointerId: number
  clientX: number
  clientY: number
}

interface ImageZoomOptions {
  onSwipe?: (direction: -1 | 1) => void
}

interface DoubleTapOptions {
  maxIntervalMs?: number
  maxDistance?: number
}

function getDistance(
  first: { clientX: number, clientY: number },
  second: { clientX: number, clientY: number },
): number {
  return Math.hypot(
    first.clientX - second.clientX,
    first.clientY - second.clientY,
  )
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false
  }

  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function getWheelZoomScale(
  currentScale: number,
  event: ZoomWheelEvent,
): number {
  const deltaPixels = event.deltaMode === 1
    ? event.deltaY * WHEEL_LINE_HEIGHT_PX
    : event.deltaY
  const sensitivity = event.ctrlKey
    ? TRACKPAD_PINCH_SENSITIVITY
    : WHEEL_SENSITIVITY
  const nextScale = currentScale * Math.exp(-deltaPixels * sensitivity)

  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale))
}

/**
 * Detects two quick, stationary taps of the same pointer type. Gestures that
 * involve a second pointer (pinch) or travel too far (pan) never count.
 */
export function createDoubleTapDetector(options: DoubleTapOptions = {}) {
  const maxIntervalMs = options.maxIntervalMs ?? DOUBLE_TAP_MAX_INTERVAL_MS
  const maxDistance = options.maxDistance ?? DOUBLE_TAP_MAX_DISTANCE_PX
  const activePointers = new Map<number, string>()
  let isGestureCanceled: boolean = false
  let downPoint: ZoomPointerEvent | null = null
  let lastTap: TapRecord | null = null

  function reset() {
    activePointers.clear()
    isGestureCanceled = false
    downPoint = null
    lastTap = null
  }

  function forgetMousePointers() {
    for (const [pointerId, pointerType] of activePointers) {
      if (pointerType === 'mouse') {
        activePointers.delete(pointerId)
      }
    }
  }

  function onPointerDown(event: ZoomPointerEvent) {
    if (event.pointerType === 'mouse') {
      activePointers.clear()
    } else {
      forgetMousePointers()
    }

    activePointers.set(event.pointerId, event.pointerType)

    if (activePointers.size > 1) {
      isGestureCanceled = true
      downPoint = null
      lastTap = null

      return
    }

    isGestureCanceled = false
    downPoint = event
  }

  function onPointerCancel(event: ZoomPointerEvent) {
    activePointers.delete(event.pointerId)
    downPoint = null
    lastTap = null

    if (activePointers.size === 0) {
      isGestureCanceled = false
    }
  }

  function onPointerUp(event: ZoomPointerEvent): boolean {
    activePointers.delete(event.pointerId)

    const wasCanceled = isGestureCanceled
    const start = downPoint

    downPoint = null

    if (activePointers.size === 0) {
      isGestureCanceled = false
    }

    if (wasCanceled || !start || event.button > 0) {
      return false
    }

    if (getDistance(start, event) > maxDistance) {
      lastTap = null

      return false
    }

    const previousTap = lastTap
    const isDoubleTap = !!previousTap
      && previousTap.pointerType === event.pointerType
      && event.timeStamp - previousTap.timeStamp <= maxIntervalMs
      && getDistance(previousTap, event) <= maxDistance

    if (isDoubleTap) {
      lastTap = null

      return true
    }

    lastTap = {
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
      timeStamp: event.timeStamp,
    }

    return false
  }

  return {
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    reset,
  }
}

/**
 * Detects a one-finger horizontal swipe on an image that is not zoomed in,
 * like the home page carousel: at least 40 px and more sideways than up or
 * down. A second pointer (pinch), a mouse or a zoomed-in image never counts,
 * so pinch zoom and panning a zoomed image keep working. Only touch and pen
 * pointers are tracked: a mouse has no implicit capture, so its release
 * outside the image never reaches the surface and would leave a stale id.
 * Returns 1 for the next image (finger moved left), -1 for the previous one
 * and 0 otherwise.
 */
export function createSwipeDetector(minDistance = SWIPE_MIN_DISTANCE_PX) {
  const activePointerIds = new Set<number>()
  let start: SwipeStart | null = null

  function reset() {
    activePointerIds.clear()
    start = null
  }

  function onPointerDown(event: ZoomPointerEvent, isZoomed: boolean) {
    if (!SWIPE_POINTER_TYPES.has(event.pointerType)) {
      return
    }

    activePointerIds.add(event.pointerId)

    const isSingleTouch = activePointerIds.size === 1

    start = isSingleTouch && !isZoomed
      ? {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
      }
      : null
  }

  function onPointerCancel(event: ZoomPointerEvent) {
    if (!SWIPE_POINTER_TYPES.has(event.pointerType)) {
      return
    }

    activePointerIds.delete(event.pointerId)
    start = null
  }

  function onPointerUp(
    event: ZoomPointerEvent,
    isZoomed: boolean,
  ): SwipeDirection {
    if (!SWIPE_POINTER_TYPES.has(event.pointerType)) {
      return 0
    }

    activePointerIds.delete(event.pointerId)

    const swipeStart = start

    start = null

    if (!swipeStart || swipeStart.pointerId !== event.pointerId || isZoomed) {
      return 0
    }

    const deltaX = event.clientX - swipeStart.clientX
    const deltaY = event.clientY - swipeStart.clientY

    if (
      Math.abs(deltaX) < minDistance
      || Math.abs(deltaX) <= Math.abs(deltaY)
    ) {
      return 0
    }

    return deltaX < 0 ? 1 : -1
  }

  return {
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    reset,
  }
}

/**
 * In-modal image zoom. Native browser zoom is not usable here: the global
 * viewport meta disables it and installed PWAs honor that.
 */
export function useImageZoom(
  surfaceRef: Readonly<ShallowRef<HTMLElement | null>>,
  options: ImageZoomOptions = {},
) {
  const doubleTapDetector = createDoubleTapDetector()
  const swipeDetector = createSwipeDetector()
  let panzoom: PanzoomObject | null = null
  let boundSurface: HTMLElement | null = null

  function onWheel(event: WheelEvent) {
    event.preventDefault()

    if (!panzoom) {
      return
    }

    panzoom.zoomToPoint(getWheelZoomScale(panzoom.getScale(), event), event)
  }

  function isZoomedIn(): boolean {
    if (!panzoom) {
      return false
    }

    return panzoom.getScale() > MIN_SCALE + ZOOMED_SCALE_TOLERANCE
  }

  function onPointerDown(event: PointerEvent) {
    doubleTapDetector.onPointerDown(event)
    swipeDetector.onPointerDown(event, isZoomedIn())
  }

  function onPointerCancel(event: PointerEvent) {
    doubleTapDetector.onPointerCancel(event)
    swipeDetector.onPointerCancel(event)
  }

  function toggleZoom(point: { clientX: number, clientY: number }) {
    if (!panzoom) {
      return
    }

    if (isZoomedIn()) {
      panzoom.reset({ animate: !prefersReducedMotion() })

      return
    }

    panzoom.zoomToPoint(DOUBLE_TAP_SCALE, point)
  }

  function onPointerUp(event: PointerEvent) {
    const swipeDirection = swipeDetector.onPointerUp(event, isZoomedIn())

    if (doubleTapDetector.onPointerUp(event)) {
      toggleZoom(event)

      return
    }

    if (swipeDirection !== 0) {
      options.onSwipe?.(swipeDirection)
    }
  }

  function unbindSurface() {
    if (!boundSurface) {
      return
    }

    boundSurface.removeEventListener('wheel', onWheel)
    boundSurface.removeEventListener('pointerdown', onPointerDown)
    boundSurface.removeEventListener('pointerup', onPointerUp)
    boundSurface.removeEventListener('pointercancel', onPointerCancel)
    boundSurface = null
  }

  function destroy() {
    unbindSurface()
    doubleTapDetector.reset()
    swipeDetector.reset()

    if (!panzoom) {
      return
    }

    panzoom.reset({ animate: false })
    panzoom.resetStyle()
    panzoom.destroy()
    panzoom = null
  }

  function setup() {
    destroy()

    const surface = surfaceRef.value

    if (!surface) {
      return
    }

    panzoom = Panzoom(surface, {
      contain: 'outside',
      minScale: MIN_SCALE,
      maxScale: MAX_SCALE,
      startScale: MIN_SCALE,
      step: PINCH_STEP,
      panOnlyWhenZoomed: true,
      cursor: 'default',
      touchAction: 'none',
    })

    surface.addEventListener('wheel', onWheel, { passive: false })
    surface.addEventListener('pointerdown', onPointerDown)
    surface.addEventListener('pointerup', onPointerUp)
    surface.addEventListener('pointercancel', onPointerCancel)
    boundSurface = surface
  }

  onBeforeUnmount(destroy)

  return {
    setup,
    destroy,
  }
}
