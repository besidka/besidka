# Tooltips

Every hint in the app is a daisyUI tooltip. The native `title` attribute is
never used for a hint: the browser draws it in its own style, late, and not at
all on keyboard focus (BES-580).

## Which one to use

- **`v-tooltip`** (`app/utils/tooltip-directive.ts`, registered by
  `app/plugins/tooltip.ts`): the default for any element. Write
  `v-tooltip="'Delete'"` or `v-tooltip="hint"`, and `v-tooltip:bottom` for the
  bottom side. An empty value shows nothing.
- **`UiButton`**: icon-only buttons already show their `title` prop as a CSS
  daisyUI tooltip. Keep using the prop there.
- **CSS daisyUI `tooltip` class with `data-tip`**: still fine where the target
  is not inside a scroll or overflow container (for example the storage expiry
  badge, `ExpirationBadge.vue`).

## How `v-tooltip` works

The directive stores the text in `data-tooltip` (also rendered on the server,
and what tests assert). On mouse hover or keyboard focus (never touch) it moves
one shared element, `.js-app-tooltip.app-tooltip.tooltip`, over the target's
box and lets daisyUI draw the bubble (`.tooltip-content`) and the tail. That
element is a manual popover, so it sits in the top layer: an overflow
container cannot clip it and an open modal `<dialog>` cannot cover it. It
flips to the other side when the bubble would leave the viewport and shifts
sideways to stay 8 px inside it; the tail stays centered on the target. It
hides on leave, blur, pointer down, scroll, resize and Escape.

A hint that repeats the element's visible text (a file name next to its own
`truncate` text) shows only while that text is cut off, and the bubble starts
at the start of the text instead of being centered on the element. Do not
add a hint that only repeats text the user can already read. Where the text
is shortened in JavaScript (`truncateFilenameMiddle`), pass the hint only when
the name was shortened and use `v-tooltip.start` for the same alignment.
Touch devices get no hover hints, so the full name must also be reachable
another way there (preview, rename, a wider layout).

Accessibility: the bubble is `aria-hidden`. When the hint adds to the
element's name (its `aria-label` or text), the directive sets
`aria-description` with the hint. An icon-only control still needs its own
`aria-label`.

## Colors

The bubble uses the daisyUI neutral tooltip, the same as the CSS tooltips,
unless it sits on a colored daisyUI button: `btn-error` gives
`tooltip-error`, and the same for primary, secondary, accent, info, success
and warning, like `UiButton` with its default `tooltipStyle: 'inherit'`. A
danger action therefore gets a red bubble. Set `data-tooltip-tone` on any
other element to choose a color. In
the dark theme `--color-neutral` and `--color-primary` equal
`--color-base-100`, the modal surface, so `main.css` gives neutral and primary
tooltips `stone-600` there. Colored variants (`tooltip-error`, `tooltip-soft`
and the rest) keep their own colors.

## Where `title` stays

Only on an `<iframe>`, where it is the frame's accessible name, and as a
component prop that is not a native attribute (dialog titles, `UiButton`).
