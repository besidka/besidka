---
paths:
  - 'app/**'
---

# Frontend

## UI rules

- Textareas get the box radius globally from `main.css` (`:where(.textarea)`), because the theme's `--radius-field: 2rem` would make them pills; do not add `rounded-*` to a `.textarea` to undo the pill shape.
- Box tabs (`tabs tabs-box`) get a pill radius globally from `main.css` (`:where(.tabs-box)`): daisyUI derives the box radius from `--tab-height`, which is wrong when a tab is taller (`min-h-11` touch targets), so the rule lets the browser clamp the radius to half the real box height. Keep every `tabs-box` on one row (`flex-nowrap` when it can overflow) and do not set a `rounded-*` on it to fix the curve.
- A row of box tabs that can be wider than a phone uses `UiScrollTabs` (`app/components/ui/ScrollTabs.vue`), never its own `overflow-x-auto`: the row scrolls sideways, an edge fades while more tabs follow, every tab is 48 px on touch and the open tab moves into view (BES-813).
- A new scrolled list of selectable rows (a picker, a panel list, any `max-h-* overflow-y-auto` list of buttons or links), and an old one you change, uses the `scroll-list` utility from `main.css` instead of its own `overflow-y-auto`/padding mix: it keeps row highlights and focus rings off the edges and fades the bottom while more rows remain. Rows inside it use `rounded-box`, never the `rounded-field` pill. The fade is a mask, so the frame (`border`, `bg-*`, `shadow-*`, `rounded-*`) goes on a wrapper (`flex min-h-0 flex-col overflow-hidden rounded-box border`) and the list inside it gets `scroll-list min-h-0 flex-1`. Never pull the list out with a negative margin (`-mx-1`) to align its rows with a heading: inside a scroll container Chrome adds the end padding after the list's edge and the container scrolls sideways. Inset the heading and any row outside the list by the same `p-1` wrapper instead, so text and hover backgrounds line up. The tools menu and the model picker keep their own padding and fade for now. Do not invent per-component padding hacks (BES-558).
- Never use the native `title` attribute for a hint or tooltip. Use `v-tooltip` (`app/utils/tooltip-directive.ts`) on any element, the `title` prop of `UiButton`, or the daisyUI `tooltip` class, so every hint has the project's daisyUI look and works in modals. `title` stays only on an `<iframe>`. An icon-only control still needs its `aria-label`. See `docs/ui/tooltips.md` (BES-580).
- **Touch targets: every small button has a 48x48 tap area (owner rule, hard).** A button smaller than the default (`btn-xs`, `btn-sm`, `size="xs"` or `size="sm"` on `UiButton`/`UiCountdownButton`, any icon-only or circle button under 48 px) MUST carry the `hitslop` utility from `main.css`, which centers a 48x48 invisible area on it. No exceptions for "it is only a menu" or "it was copied from a sibling without it": fix the sibling too when you touch it. Rows stacked tighter than 48 px (menu items, list actions) cannot share overlapping slop, so they get `pointer-coarse:min-h-12` instead (48 px tall on touch screens). Neighboring slops must not overlap: keep at least `gap-3` between small icon buttons or raise them on touch. `tests/unit/scripts/small-button-hitslop.spec.ts` fails when any `.vue` file gains a small button without either class (older files are in a baseline that may only go down: `node scripts/small-button-hitslop.mjs`). Every UI thread and every reviewer checks this in the diff and on the 390 px screenshots. See `docs/ui/touch-targets.md`.
- A small menu built on `<details class="dropdown">` calls `useDropdownKeyboard(dropdownRef)`: it closes the menu on Esc and when Tab or a screen reader moves focus out. Never write those handlers by hand. A page that also listens for Esc checks `event.defaultPrevented`. Check in full Chrome, the headless shell hides one case. See `docs/ui/dropdown-menus.md` (BES-677).
- A `<dialog>` with a `v-model:open` calls `useOpenDialog(open, modal)`. Never
  watch `open` alone: a lazy component can mount with `open` already true, before
  the element exists, and then the window never opens (BES-753).
- **Remove versus Delete (owner rule).** "Remove" is only for what can come back (taken out of a place, data kept or restorable); "Delete" is only for what is gone for good. Pick the word from what the code really does and use it everywhere for that action: button text, tooltips, `aria-label`, toasts, function and route names, Besidka tools and MCP tools (`deletePhoto`, `delete_profile_photo`). Every button that starts a Remove or Delete action uses `UiCountdownButton` (`app/components/ui/CountdownButton.vue`): a 5-second countdown, cancel by pressing the same focused button again or Esc, instead of an "Are you sure?" dialog. Move an older `useConfirm()` delete or remove button to it when you next change its component. See `docs/ui/remove-vs-delete.md` (BES-590).
- The outer element of a page or layout is positioned (`relative z-30`, like the
  `default`, `legal` and `profile` layouts). The page gradient is a fixed
  `body::before`, so it paints over content that is not positioned, and
  Playwright still calls that content visible (BES-705).
- In pages, components and app plugins set a response header with
  `useResponseHeader(name)`, never with h3 helpers on `useRequestEvent()`.
- Never write a fixed color in `app/`: no Tailwind shade (`bg-pink-100`), hex or
  `oklch(...)`. Use a daisyUI color or a token from the theme blocks in
  `main.css`, so it follows the color theme. `scripts/fixed-colors.mjs` checks it
  and lists the colors that carry a meaning. See `docs/color-themes.md`.
- In frontend code, use `exception.message` for error titles, not `exception.statusMessage`.

## Before you change a screen

Fetch https://daisyui.com/llms.txt for the daisyUI 5 component reference. Compare
a new element side by side with its closest sibling, at 1440 and 390 px and in
both themes: spacing, sizes, icons, states. Put a settings group in a card like
its siblings, and provider settings in that provider's card.

## Shared code

**Shared types import**: Always use the `#shared` alias for importing types and utilities from the `shared/` directory. Never use relative imports.
  ```typescript
  // Correct - use #shared alias
  import type { User } from '#shared/types/auth.d'
  import type { Chat } from '#shared/types/chats.d'
  import type { Providers, Provider, Model } from '#shared/types/providers.d'
  import { getModel } from '#shared/utils/model'

  // Wrong - relative imports
  import type { User } from '../../shared/types/auth.d'
  import { getModel } from '../shared/utils/model'
  ```

**Composables**: Frontend state/logic in `app/composables/`. The `useChat()` composable manages chat state with AI SDK.

## Keys

`useUserKeys()` answers for the space on the screen, `usePersonalKeys()` for the
person's own keys. A hint about a missing key gets its words and its link from
`useKeyAccess()`: a member of an organization cannot add a key, and
`/profile/keys` does not help there. See "Keys" in `docs/organizations.md`.

## Profile pages

**Profile pages navigation**: every new top-level page under
`app/pages/profile/` gets three entries:
- a tab in the `tabs` array of `app/layouts/profile.vue`;
- a quick-access row in the Settings group of the search popup
  (`app/components/Search/Modal.client.vue`), with the same icon and label as
  the tab, and its id added to `tests/unit/components/Search/Modal.spec.ts`;
- nothing in the sidebar user dropdown (`app/components/Sidebar/AuthCta.vue`)
  by default. That dropdown holds only the most important pages (Preferences,
  Security, API Keys, and the organization for its owner); add to it only when
  the owner asks, and measure the row again (`.sidebar-clip` in `main.css`). On
  chat pages, where slot 5 of the pill is the Chat context button instead of
  "⋯", Pin sidebar and Cookie settings are reached through the search popup's
  Interface group (`docs/chats/context-panel.md`).

The profile tabs show every label only from `lg`. Below that, only the active
tab shows its label and the rest show icons. On a phone the row scrolls.
Re-check the tab row at 768 to 1024px when you add one.

## Vue and Nuxt

- Use async functions with `await nextTick()` instead of callback style:
  ```typescript
  // Correct
  async function handleClick() {
    await nextTick()
    doSomething()
  }

  // Wrong
  function handleClick() {
    nextTick(() => {
      doSomething()
    })
  }
  ```
- Use `shallowRef()` for primitives instead of `ref()` for better performance
- Rely on Nuxt auto-imports; avoid explicit imports unless required to resolve errors
- For GET requests on component setup/mount, use `useFetch`/`useLazyFetch`
  instead of custom `$fetch` calls in `onMounted`.
- Always `await` data-fetching composables (`useFetch`, `useLazyFetch`,
  `useAsyncData`, `useLazyAsyncData`) when calling them directly in
  `<script setup>` or page/component code. However, **do not `await` them
  inside wrapper composables** — this causes unexpected behavior. See
  [Nuxt docs](https://nuxt.com/docs/api/composables/use-async-data).
- Pass the key of `useAsyncData`/`useLazyAsyncData` as a string or a
  `computed` ref, never as a getter. The build option
  `extractAsyncDataHandlers` takes the first function argument for the
  handler, so a getter key throws NUXT_E3008 in a built app only (BES-657).
  `tests/unit/scripts/async-data-keys.spec.ts` checks it.
- For `$fetch`/`useFetch`/`useLazyFetch`/`useAsyncData`/`useLazyAsyncData`,
  prefer Nuxt/Nitro route-type inference.
- Do not add explicit generic response types for those APIs by default
  (for example, avoid `$fetch<Foo>()` and `useFetch<Foo>()`).
- Add explicit response generics only when typecheck cannot be solved with
  inferred route types, and keep that exception minimal and local.
- Custom runtime hooks: declare types in `app/types/runtime-hooks.d.ts`, not in `index.d.ts`
- Nuxt hooks registered via `nuxtApp.hook()` do not require cleanup in `onUnmounted`
- Runtime DOM selectors must not use `data-testid`. Reserve `data-testid` for
  tests only; use explicit JS hook classes (`js-*`) for runtime queries:
  ```vue
  <!-- Good -->
  <dialog class="js-files-modal modal modal-bottom sm:modal-middle" />
  ```
  ```typescript
  // Good
  const isFilesModalOpen = !!document.querySelector(
    'dialog.js-files-modal[open]',
  )
  ```
  ```vue
  <!-- Bad -->
  <dialog
    data-testid="files-modal"
    class="modal modal-bottom sm:modal-middle"
  />
  ```
  ```typescript
  // Bad
  const isFilesModalOpen = !!document.querySelector(
    'dialog[data-testid="files-modal"][open]',
  )
  ```
- When editing large components (100+ lines), check for existing composable declarations before adding new ones (e.g., `useNuxtApp()`, `useRoute()`, `useRouter()`). Search the entire `<script setup>` block to avoid duplicate declarations that cause "Cannot redeclare block-scoped variable" errors

## Watchers

**Choosing the right watcher:**
- Use `watch()` when you need access to **old and new values**, or when watching a specific source explicitly
- Use `watchEffect()` or `watchPostEffect()` when you need side effects that depend on **multiple reactive dependencies** - they auto-track all accessed refs
- In `.client.vue` components or those wrapped in `<ClientOnly>`, use `flush: 'post'` to ensure DOM is updated before callback runs:
  ```typescript
  watch(source, callback, { flush: 'post' })
  watchPostEffect(() => { /* DOM is ready */ })
  ```

**Cleanup with `onCleanup`**: Use the `onCleanup` callback (third argument) to cancel stale async operations. This runs before the next callback execution and when the watcher stops:
```typescript
watch(id, (newId, _oldId, onCleanup) => {
  const controller = new AbortController()
  fetch(`/api/${newId}`, { signal: controller.signal })
  onCleanup(() => controller.abort())
})

watchEffect((onCleanup) => {
  const controller = new AbortController()
  fetch(`/api/${id.value}`, { signal: controller.signal })
  onCleanup(() => controller.abort())
})
```

**Performance considerations:**
- Avoid `deep: true` on large objects - traverses all nested properties
- Prefer getter functions over reactive objects: `watch(() => obj.prop, cb)` instead of `watch(obj, cb, { deep: true })`
- Never use `flush: 'sync'` unless absolutely necessary (cache invalidation) - triggers on every mutation without batching

## Errors

Always use `parseError` from evlog when catching errors from `$fetch`:

```typescript
import { parseError } from 'evlog'

try {
  await $fetch('/api/checkout')
} catch (exception) {
  const parsedException = parseError(exception)

  // parsedException.message - user-facing title (required)
  // parsedException.why - technical reason (optional)
  // parsedException.fix - actionable solution (optional)
  // parsedException.link - documentation URL (optional)
  useErrorMessage(
    parsedException.message || 'Something went wrong',
    parsedException.why,
  )
}
```

**Why `parseError`?** When the server throws `createError()`, it's serialized to an HTTP response. The client needs `parseError()` to extract all structured fields (`message`, `why`, `fix`, `link`) from the error response.

**Pattern for all client-side error handling:**
- Catch as `exception` (unknown type)
- Use `parseError(exception)` to extract structured fields
- Pass `parsedException.message` as title, `parsedException.why` as description
- Never use `parsedException?.data?.message` or `parsedException.statusMessage`

## Data loading and modals

- For GET data needed during component setup/mount, use `useFetch` or
  `useLazyFetch` (prefer `useLazyFetch` when navigation must not block).
- Use `$fetch` for mutation requests and imperative user-triggered actions.
- Use `$fetch` with `query` option, not query strings in URLs:
  ```typescript
  // Correct for imperative/user-triggered fetches
  $fetch('/api/v1/files', { query: { offset, limit } })
  // Wrong - causes Vue Router warnings
  $fetch(`/api/v1/files?offset=${offset}&limit=${limit}`)
  ```
- Delayed loading indicators (300ms threshold) prevent visual jumps on fast responses
- Sticky header/footer in modals: use `shrink-0` for fixed areas, `flex-1 min-h-0 overflow-y-auto` for scrollable content
- Client-only components (modals, interactive widgets):
  - Use `.client.vue` suffix for components that should only render on client
  - Use `<Lazy` prefix when referencing them in templates (e.g., `<LazyChatInputFilesModal>`)
  - Wrap in `<ClientOnly>` when a skeleton fallback improves UX
- Skeleton loading:
  - Use `skeleton` alone for text or logo elements
  - Use `skeleton skeleton--default` for box or line areas
  - Ensures consistent appearance across light/dark themes

## iOS

When a change touches mobile layout, the on-screen keyboard, bottom sheets,
focus, paste or anything else iOS-specific, verify it in the iOS Simulator
in **both** modes, because they behave differently (viewport, keyboard,
safe areas, toolbars):

1. **Safari**: open the page in Safari.
2. **PWA**: in Safari use Share → Add to Home Screen, then open Besidka from
   the home-screen icon (standalone mode) and repeat the same checks.

Run both with `node scripts/ios-check.mjs <pull request number> <steps file>`,
which needs no Mac: it uses a macOS runner of GitHub. See `ios-check.yml` in
`.github/workflows/README.md`. Its log and screenshots are public, so use a
throwaway account. Ask the owner only for what it cannot show: a real iPhone or
an iOS newer than the runner's.

Prefer testing a **deployed** build (the PR preview
`https://pr-<n>-besidka.chernenko.workers.dev`), because it is closest to
production. The PWA check is only meaningful there: `pnpm run dev` disables
the PWA module (`devOptions.enabled: false`), so the page has no web app
manifest and iOS opens the home-screen icon as a half-browser web app (title
bar and toolbar) instead of full screen. Never type the owner's password.

On a Mac, a local dev server (`pnpm run dev`, the simulator reaches the Mac's
`localhost`) is fine for debugging when you need server logs or fast
iteration, in Safari only. Sign in there with a test account created through
the auth API with the e2e helper's dummy Turnstile token
(`tests/e2e/helpers/auth.ts`). Confirm the final result on the deployed
preview in both Safari and PWA mode: a bug can show in one mode and not the
other.

Show the on-screen keyboard (the simulator hides it while a hardware
keyboard is connected) and focus fields by tapping, the way a user does:
toggling the keyboard on an already focused field does not reproduce real
behavior. Report which build and mode each result came from.
