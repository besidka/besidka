export interface AvatarCropSquare {
  x: number
  y: number
  size: number
}

export interface AvatarCropView {
  zoom: number
  centerX: number
  centerY: number
}

export interface AvatarCropSize {
  width: number
  height: number
}

export interface AvatarCropBounds {
  left: number
  top: number
  right: number
  bottom: number
}

export type AvatarCropHandle
  = | 'top-left'
    | 'top'
    | 'top-right'
    | 'right'
    | 'bottom-right'
    | 'bottom'
    | 'bottom-left'
    | 'left'

export const AVATAR_CROP_HANDLES: readonly AvatarCropHandle[] = [
  'top-left',
  'top',
  'top-right',
  'right',
  'bottom-right',
  'bottom',
  'bottom-left',
  'left',
]

export const AVATAR_CROP_MIN_ZOOM = 1
export const AVATAR_CROP_MAX_ZOOM = 5
export const AVATAR_CROP_MIN_STAGE_SIZE = 48
/**
 * On touch screens the four corner handles are 48 px tap areas, so the
 * square never gets smaller than two of them side by side: the handles do
 * not overlap and the middle stays free to drag.
 */
export const AVATAR_CROP_MIN_TOUCH_STAGE_SIZE = 96
export const AVATAR_CROP_CORNER_HANDLES: readonly AvatarCropHandle[] = [
  'top-left',
  'top-right',
  'bottom-right',
  'bottom-left',
]

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return (min + max) / 2
  }

  return Math.min(Math.max(value, min), max)
}

export function clampZoom(zoom: number): number {
  return clamp(zoom, AVATAR_CROP_MIN_ZOOM, AVATAR_CROP_MAX_ZOOM)
}

/**
 * Scale from image pixels to stage pixels: the image fits the stage at
 * zoom 1 and grows from there.
 */
export function getViewScale(
  image: AvatarCropSize,
  stage: AvatarCropSize,
  zoom: number,
): number {
  if (!image.width || !image.height) {
    return 1
  }

  const fitScale = Math.min(
    stage.width / image.width,
    stage.height / image.height,
  )

  return fitScale * zoom
}

/**
 * The part of the image the stage shows, in image pixels.
 */
export function getVisibleBounds(
  image: AvatarCropSize,
  stage: AvatarCropSize,
  view: AvatarCropView,
): AvatarCropBounds {
  const scale = getViewScale(image, stage, view.zoom)
  const halfWidth = stage.width / 2 / scale
  const halfHeight = stage.height / 2 / scale

  return {
    left: Math.max(view.centerX - halfWidth, 0),
    top: Math.max(view.centerY - halfHeight, 0),
    right: Math.min(view.centerX + halfWidth, image.width),
    bottom: Math.min(view.centerY + halfHeight, image.height),
  }
}

/**
 * Keeps the view on the image: when the zoomed image is larger than the
 * stage, no empty space shows on that axis; otherwise it stays centered.
 */
export function clampView(
  image: AvatarCropSize,
  stage: AvatarCropSize,
  view: AvatarCropView,
): AvatarCropView {
  const zoom = clampZoom(view.zoom)
  const scale = getViewScale(image, stage, zoom)
  const halfWidth = stage.width / 2 / scale
  const halfHeight = stage.height / 2 / scale

  return {
    zoom,
    centerX: clamp(view.centerX, halfWidth, image.width - halfWidth),
    centerY: clamp(view.centerY, halfHeight, image.height - halfHeight),
  }
}

/**
 * Keeps the square inside the bounds: it shrinks when it is larger than
 * the bounds, then slides back inside.
 */
export function clampCrop(
  crop: AvatarCropSquare,
  bounds: AvatarCropBounds,
  minSize: number,
): AvatarCropSquare {
  const maxSize = Math.min(
    bounds.right - bounds.left,
    bounds.bottom - bounds.top,
  )
  const size = clamp(crop.size, Math.min(minSize, maxSize), maxSize)

  return {
    size,
    x: clamp(crop.x, bounds.left, bounds.right - size),
    y: clamp(crop.y, bounds.top, bounds.bottom - size),
  }
}

/**
 * The full photo: the largest square that fits, centered. A square photo
 * starts with nothing cut off.
 */
export function createInitialCrop(image: AvatarCropSize): AvatarCropSquare {
  const size = Math.min(image.width, image.height)

  return {
    size,
    x: (image.width - size) / 2,
    y: (image.height - size) / 2,
  }
}

export function createInitialView(image: AvatarCropSize): AvatarCropView {
  return {
    zoom: AVATAR_CROP_MIN_ZOOM,
    centerX: image.width / 2,
    centerY: image.height / 2,
  }
}

export function moveCrop(
  crop: AvatarCropSquare,
  deltaX: number,
  deltaY: number,
  bounds: AvatarCropBounds,
): AvatarCropSquare {
  return clampCrop(
    { ...crop, x: crop.x + deltaX, y: crop.y + deltaY },
    bounds,
    0,
  )
}

/**
 * Resizes the square from one handle, in image pixels. A corner keeps the
 * opposite corner in place; a side keeps the opposite side in place and
 * the square centered along it. The square never leaves the bounds and
 * never gets smaller than `minSize`.
 */
export function resizeCrop(
  crop: AvatarCropSquare,
  handle: AvatarCropHandle,
  deltaX: number,
  deltaY: number,
  bounds: AvatarCropBounds,
  minSize: number,
): AvatarCropSquare {
  const right = crop.x + crop.size
  const bottom = crop.y + crop.size
  const centerX = crop.x + crop.size / 2
  const centerY = crop.y + crop.size / 2
  const growsLeft = handle.endsWith('left')
  const growsTop = handle.startsWith('top')
  const isCorner = handle.includes('-')
  let requested: number

  if (isCorner) {
    const widthChange = growsLeft ? -deltaX : deltaX
    const heightChange = growsTop ? -deltaY : deltaY

    requested = crop.size + Math.max(widthChange, heightChange)
  } else if (handle === 'left' || handle === 'right') {
    requested = crop.size + (handle === 'left' ? -deltaX : deltaX)
  } else {
    requested = crop.size + (handle === 'top' ? -deltaY : deltaY)
  }

  const anchorX = growsLeft
    ? right
    : handle.endsWith('right') ? crop.x : centerX
  const anchorY = growsTop
    ? bottom
    : handle.startsWith('bottom') ? crop.y : centerY
  const horizontalRoom = growsLeft
    ? anchorX - bounds.left
    : handle.endsWith('right')
      ? bounds.right - anchorX
      : 2 * Math.min(anchorX - bounds.left, bounds.right - anchorX)
  const verticalRoom = growsTop
    ? anchorY - bounds.top
    : handle.startsWith('bottom')
      ? bounds.bottom - anchorY
      : 2 * Math.min(anchorY - bounds.top, bounds.bottom - anchorY)
  const maxSize = Math.min(horizontalRoom, verticalRoom)
  const size = clamp(requested, Math.min(minSize, maxSize), maxSize)
  const x = growsLeft
    ? anchorX - size
    : handle.endsWith('right') ? anchorX : anchorX - size / 2
  const y = growsTop
    ? anchorY - size
    : handle.startsWith('bottom') ? anchorY : anchorY - size / 2

  return { x, y, size }
}

/**
 * Zooms around a point of the stage (the pointer, the pinch center or the
 * square's center), so that point stays where it is.
 */
export function zoomViewAt(
  image: AvatarCropSize,
  stage: AvatarCropSize,
  view: AvatarCropView,
  nextZoom: number,
  stagePoint: { x: number, y: number },
): AvatarCropView {
  const scale = getViewScale(image, stage, view.zoom)
  const zoom = clampZoom(nextZoom)
  const nextScale = getViewScale(image, stage, zoom)
  const imageX = view.centerX + (stagePoint.x - stage.width / 2) / scale
  const imageY = view.centerY + (stagePoint.y - stage.height / 2) / scale

  return clampView(image, stage, {
    zoom,
    centerX: imageX - (stagePoint.x - stage.width / 2) / nextScale,
    centerY: imageY - (stagePoint.y - stage.height / 2) / nextScale,
  })
}

export function imageToStage(
  image: AvatarCropSize,
  stage: AvatarCropSize,
  view: AvatarCropView,
  point: { x: number, y: number },
): { x: number, y: number } {
  const scale = getViewScale(image, stage, view.zoom)

  return {
    x: (point.x - view.centerX) * scale + stage.width / 2,
    y: (point.y - view.centerY) * scale + stage.height / 2,
  }
}

/**
 * The crop in whole image pixels, inside the image, for drawing.
 */
export function roundCrop(
  crop: AvatarCropSquare,
  image: AvatarCropSize,
): AvatarCropSquare {
  const size = Math.max(
    1,
    Math.min(Math.round(crop.size), image.width, image.height),
  )

  return {
    size,
    x: clamp(Math.round(crop.x), 0, image.width - size),
    y: clamp(Math.round(crop.y), 0, image.height - size),
  }
}

/**
 * The square after a zoom, keeping its size on the screen: zooming in cuts
 * a smaller part of the photo, zooming out a larger one. Its center stays
 * on the same point of the photo, and it never leaves the visible part.
 */
export function zoomCrop(
  crop: AvatarCropSquare,
  previousScale: number,
  nextScale: number,
  bounds: AvatarCropBounds,
  minSize: number,
): AvatarCropSquare {
  const centerX = crop.x + crop.size / 2
  const centerY = crop.y + crop.size / 2
  const maxSize = Math.min(
    bounds.right - bounds.left,
    bounds.bottom - bounds.top,
  )
  const requested = nextScale > 0
    ? crop.size * previousScale / nextScale
    : crop.size
  const size = clamp(requested, Math.min(minSize, maxSize), maxSize)

  return clampCrop(
    { x: centerX - size / 2, y: centerY - size / 2, size },
    bounds,
    minSize,
  )
}
