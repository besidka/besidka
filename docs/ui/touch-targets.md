# Touch targets (owner rule)

Every control a person taps must have a tap area of at least 48x48 CSS
pixels, the size Android's accessibility guidance and Material use (Apple
asks for 44x44, WCAG 2.5.8 for 24x24; 48 covers all three). The owner has
asked for this many times; it is a hard rule, not a preference.

## The rule

- A button smaller than the default daisyUI size (`btn-xs` is 24 px,
  `btn-sm` is 32 px, and `size="xs"` or `size="sm"` on `UiButton` and
  `UiCountdownButton`) always carries the `hitslop` utility.
- `hitslop` (`app/assets/css/main.css`) adds a centered `::before` that is at
  least 48 px wide and 48 px tall, and `cursor: pointer`. It sets
  `position: relative` only when the element is not already `absolute`,
  `fixed` or `sticky`, so it is safe on a positioned button such as a dialog
  close button or the profile photo pencil.
- Two slops must never overlap, or a tap meant for one button reaches its
  neighbor. Small icon buttons in a row keep at least `gap-3` between them
  (32 + 16 = 48). Rows stacked closer than 48 px, such as the items of a
  dropdown menu, use `pointer-coarse:min-h-12` instead: on a touch screen each
  row becomes 48 px tall, with a mouse it keeps its compact height.
  A small dropdown menu gets this for all its items from the `menu-touch`
  utility on its list (`docs/ui/dropdown-menus.md`).
- A `<summary>` row (such as "Arguments" under a reasoning step) follows the
  same rule: `pointer-coarse:min-h-12 pointer-coarse:content-center`. A
  `hitslop` does not work inside daisyUI's `collapse`, which clips it
  (BES-691).
- A row of box tabs gets its touch area from `UiScrollTabs`: each tab is at
  least 48x48 px on a touch screen, and the row scrolls sideways when the tabs
  do not fit (BES-813).
- A text link in a list, such as a search result, gets
  `pointer-coarse:min-h-12 pointer-coarse:content-center` on the link itself,
  and the list drops its gap on touch. A `hitslop` is clipped by `truncate`
  (BES-699).
- A narrower slop is allowed only where a full one would overlap a neighbor
  that cannot move, for example `hitslop before:h-11` on filter chips. Say why
  in the pull request.
- Copying a sibling is no excuse. When the sibling has no slop, add it there
  too in the same change.

## The guard

`scripts/small-button-hitslop.mjs` reads every `.vue` template in `app/` and
lists each opening tag that is small (see above) and has neither `hitslop`
nor `pointer-coarse:min-h-12`. `tests/unit/scripts/small-button-hitslop.spec.ts`
fails when a file has more such tags than its entry in
`tests/unit/scripts/small-button-hitslop.baseline.json` (files written before
the rule, 2026-12-13). A new file has no entry, so it must have none.

- Run `node scripts/small-button-hitslop.mjs` to list the remaining tags.
- After fixing old files, lower the baseline with
  `node scripts/small-button-hitslop.mjs --write-baseline`. Never raise it.
- The guard reads only template tags. A class list built in the script
  section (for example `TRIGGER_CLASS` in
  `app/components/Profile/Photo/EditButton.vue`) is not checked, so
  reviewers read those by hand.

## Review checklist

- Grep the diff for `btn-xs`, `btn-sm`, `size="xs"` and `size="sm"`; each one
  has `hitslop` or, for a stacked row, `pointer-coarse:min-h-12`.
- On the 390 px screenshots, no two tap areas overlap and no small button
  sits closer than 48 px to the screen edge without room for its slop.
