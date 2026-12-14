import { describe, expect, it } from 'vitest'
import {
  AVATAR_CROP_MAX_ZOOM,
  clampCrop,
  clampView,
  createInitialCrop,
  createInitialView,
  getViewScale,
  getVisibleBounds,
  imageToStage,
  moveCrop,
  resizeCrop,
  roundCrop,
  zoomCrop,
  zoomViewAt,
} from '~/utils/avatar-crop'

const image = { width: 2000, height: 1000 }
const stage = { width: 400, height: 400 }
const bounds = { left: 0, top: 0, right: 2000, bottom: 1000 }

describe('avatar crop', () => {
  it('starts with the full photo, the largest centered square', () => {
    expect(createInitialCrop(image)).toEqual({ x: 500, y: 0, size: 1000 })
    expect(createInitialCrop({ width: 350, height: 350 }))
      .toEqual({ x: 0, y: 0, size: 350 })
  })

  it('fits the image in the stage at zoom 1', () => {
    expect(getViewScale(image, stage, 1)).toBe(0.2)
    expect(getViewScale(image, stage, 2)).toBe(0.4)
  })

  it('keeps the square inside the image when moved', () => {
    const crop = { x: 600, y: 100, size: 800 }

    expect(moveCrop(crop, -5000, 50, bounds)).toEqual({
      x: 0,
      y: 150,
      size: 800,
    })
    expect(moveCrop(crop, 5000, 5000, bounds)).toEqual({
      x: 1200,
      y: 200,
      size: 800,
    })
  })

  it('resizes from a corner keeping the opposite corner', () => {
    const crop = { x: 600, y: 100, size: 400 }
    const next = resizeCrop(crop, 'bottom-right', 100, 50, bounds, 10)

    expect(next).toEqual({ x: 600, y: 100, size: 500 })

    const fromTopLeft = resizeCrop(crop, 'top-left', -50, -50, bounds, 10)

    expect(fromTopLeft).toEqual({ x: 550, y: 50, size: 450 })
  })

  it('resizes from a side keeping the square centered along it', () => {
    const crop = { x: 600, y: 300, size: 400 }
    const next = resizeCrop(crop, 'right', 100, 0, bounds, 10)

    expect(next).toEqual({ x: 600, y: 250, size: 500 })
  })

  it('never grows past the image or shrinks below the minimum', () => {
    const crop = { x: 600, y: 100, size: 400 }

    expect(resizeCrop(crop, 'bottom', 0, 5000, bounds, 10).size).toBe(900)
    expect(resizeCrop(crop, 'left', 5000, 0, bounds, 64).size).toBe(64)
  })

  it('shrinks a square that no longer fits the visible part', () => {
    expect(clampCrop(
      { x: 0, y: 0, size: 900 },
      { left: 100, top: 100, right: 600, bottom: 500 },
      10,
    )).toEqual({ x: 100, y: 100, size: 400 })
  })

  it('zooms around a point that stays in place', () => {
    const view = createInitialView(image)
    const point = { x: 300, y: 200 }
    const before = { x: 1500, y: 500 }
    const zoomed = zoomViewAt(image, stage, view, 2, point)

    expect(imageToStage(image, stage, zoomed, before).x).toBeCloseTo(300)
    expect(zoomed.zoom).toBe(2)
    expect(zoomViewAt(image, stage, view, 99, point).zoom)
      .toBe(AVATAR_CROP_MAX_ZOOM)
  })

  it('keeps the zoomed view on the image', () => {
    const view = clampView(image, stage, {
      zoom: 4,
      centerX: 0,
      centerY: 0,
    })

    expect(view.centerX).toBe(250)
    expect(view.centerY).toBe(250)
    expect(getVisibleBounds(image, stage, view)).toEqual({
      left: 0,
      top: 0,
      right: 500,
      bottom: 500,
    })
  })

  it('rounds the crop to whole pixels inside the image', () => {
    expect(roundCrop({ x: 1599.6, y: -0.4, size: 400.4 }, image)).toEqual({
      x: 1600,
      y: 0,
      size: 400,
    })
  })

  it('zooms the square with the photo, keeping its size on screen', () => {
    const zoomedIn = zoomCrop(
      { x: 500, y: 0, size: 1000 },
      0.2,
      0.4,
      { left: 500, top: 250, right: 1500, bottom: 750 },
      10,
    )

    expect(zoomedIn).toEqual({ x: 750, y: 250, size: 500 })

    const zoomedOut = zoomCrop(
      { x: 750, y: 250, size: 500 },
      0.4,
      0.2,
      bounds,
      10,
    )

    expect(zoomedOut).toEqual({ x: 500, y: 0, size: 1000 })
  })

  it('never lets a zoomed square leave the visible part', () => {
    const crop = zoomCrop(
      { x: 0, y: 0, size: 1000 },
      0.2,
      0.1,
      bounds,
      10,
    )

    expect(crop).toEqual({ x: 0, y: 0, size: 1000 })
  })
})
