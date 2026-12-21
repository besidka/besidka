# Image preview modal

`app/components/Chat/ImagePreview.client.vue` is the full-size image modal
opened from generated and attached images. Zoom lives in
`app/composables/image-zoom.ts` (`useImageZoom`).

## Why `@panzoom/panzoom` and not native zoom

The global viewport meta in `nuxt.config.ts` is
`width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no`.
iOS Safari tabs ignore it, but the installed home-screen PWA honors it, so
native pinch zoom works in one and not the other. The modal therefore owns
its zoom. Do not loosen the viewport meta to fix this: it is global and would
change every page.

`@panzoom/panzoom` is already a dependency (`prose/MermaidViewer.client.vue`).
It handles pointer-event pinch and pan; wheel and double-tap are added by the
composable.

## Structure

The zoom target is a surface that fills the modal body (`absolute inset-0`,
`touch-none`) and centers the `<img>` (`object-contain`). The image is not the
target, so `contain: 'outside'` clamps against the body: at fit scale the
surface equals the body, so there is nothing to pan, and zoomed in the
surface can never leave the body. `touch-action: none` is set on the surface
and its parent (the body) only, never on the header buttons.

## Gestures

| Input | Behavior |
| --- | --- |
| Pinch (touch) | zoom, min 1 (fit), max 5 |
| Drag | pan, only while zoomed |
| Wheel / trackpad pinch (`ctrl` wheel) | zoom about the cursor |
| Double tap (touch) / double click (mouse) | fit to 2.5x on the tapped point, or back to fit when already zoomed |
| Horizontal swipe (touch, pen) | next or previous image in a gallery, only at fit scale |

Double tap and double click share one detector
(`createDoubleTapDetector`): two `pointerup` events of the same
`pointerType` within 300 ms and 25 px. It ignores secondary mouse buttons,
drags longer than 25 px, and any gesture that involved a second pointer
(pinch), so a pinch never ends in a zoom toggle. There is no `dblclick`
listener, which would double-fire on touch browsers that synthesize it.

A swipe works like the home page carousel lightbox (BES-643): one touch or
pen pointer, at least 40 px sideways and more sideways than up or down,
with the image at fit scale when the finger goes down and when it lifts
(`createSwipeDetector`). Moving the finger left goes to the next image. A
mouse drag, a pinch (second pointer), a canceled pointer and a zoomed-in
image never count, so a drag on a zoomed image keeps panning it. A double
tap wins over a swipe on the same `pointerup`. `useImageZoom` reports the
swipe through its `onSwipe` option, and the dialog turns it into the same
`navigate` event as the arrow buttons and keys, so it stops at the first and
last image and does nothing without a gallery (`position.total` under 2).

Every step (swipe, arrow button or arrow key) slides like the home carousel:
the image sits in a full-size slide keyed by `src` inside a `<Transition>`,
the old slide leaves and the new one enters from the side the user moved
toward, in 300 ms (`motion-reduce:transition-none` turns it off). Opening
the viewer never slides: the slide direction starts at 0 (no transition
classes) on every open and close, and only `navigate()` sets it. Panzoom is
rebuilt at fit scale on the `src` change, as before.

The swipe detector tracks only touch and pen pointers. A mouse has no
implicit pointer capture, so a mouse press released outside the image never
reaches the surface; a stale mouse id would make the next touch look like a
second finger and block swipes and double taps. For the same reason the
double tap detector drops any mouse id when a touch or pen pointer goes
down.

Zooming in is instant (`zoomToPoint` cannot animate); resetting to fit
animates unless `prefers-reduced-motion: reduce` is set.

## Reset rules

Panzoom is created when the dialog becomes visible and again whenever `src`
changes (a fresh instance starts at scale 1). It is destroyed (after a
non-animated reset) when the dialog closes and on unmount, so reopening
always starts at fit.

## Known limits

- The surface is the clamp box, so the letterbox bars around a
  non-matching aspect ratio can be panned into view when zoomed; the image
  itself never leaves the viewport.
- Rotating the device while zoomed is re-clamped on the next pan, not
  immediately.
