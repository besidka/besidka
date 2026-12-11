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

Accessibility: the bubble is `aria-hidden`. When the hint adds to the
element's name (its `aria-label` or text), the directive sets
`aria-description` with the hint. An icon-only control still needs its own
`aria-label`.

## Colors

The bubble uses the daisyUI neutral tooltip, the same as the CSS tooltips. In
the dark theme `--color-neutral` and `--color-primary` equal
`--color-base-100`, the modal surface, so `main.css` gives neutral and primary
tooltips `stone-600` there. Colored variants (`tooltip-error`, `tooltip-soft`
and the rest) keep their own colors.

## Where `title` stays

Only on an `<iframe>`, where it is the frame's accessible name, and as a
component prop that is not a native attribute (dialog titles, `UiButton`).
