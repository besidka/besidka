# Remove versus Delete, and the countdown confirm button

Owner rule (BES-590, 2026-12-13). It applies to every new or changed
destructive action: UI labels, tooltips, `aria-label`s, toasts, function
names, route names, Besidka tools and MCP tools.

## The words

- **Remove** means the thing can come back. The user takes it out of a
  place, but the data still exists or can be restored: detach a file from a
  message, take a chat out of a project, unpin, unlink an item that stays in
  the library, move to trash or archive.
- **Delete** means it is gone for good. Besidka cannot restore it: the row,
  the R2 object or the stored secret is destroyed. Examples: delete an API
  key, delete a profile photo, delete the account, delete a file from
  storage.

Pick the word from what the code really does, not from what sounds softer.
If an action destroys data, it is Delete everywhere, from the button text to
the function name (`deletePhoto`, `delete_profile_photo`). If it only takes
something out of a place, it is Remove everywhere (`removeAttachment`,
`remove_from_project`). Never mix the two for one action, for example a
"Remove" button that calls `deleteX`.

Success and error messages follow the same word: "Profile photo deleted",
"File removed from the message".

More examples: Remove a screenshot picked in the feedback form (it is still
on the user's device), and Delete feedback or Delete screenshots in the
admin feedback page (the row or the R2 objects are destroyed). All three use
the countdown button.

## The countdown confirm button

Every button that starts a Remove or Delete action uses
`UiCountdownButton` (`app/components/ui/CountdownButton.vue`) instead of a
confirmation dialog:

- The first press starts a 5-second countdown. The button turns solid, a
  ring and the seconds left replace the icon, and the text becomes Cancel.
- Pressing the same button again, or Esc, cancels. The button keeps focus
  the whole time, so a keyboard or screen reader user can cancel at once.
- When the countdown ends, the component emits `confirm` and the action
  runs. `start` and `cancel` are emitted too.
- Screen readers hear "<actionText> in N. Press again to cancel." through an
  assertive live region. With reduced motion the ring and the number do not
  animate.

Usage:

```vue
<UiCountdownButton
  text="Delete"
  action-text="Deleting your API key"
  icon-name="lucide:trash-2"
  mode="error"
  @confirm="onDeleteKey"
/>
```

It takes the `UiButton` props (`mode`, `size`, `ghost`, `outline`, `block`,
`iconName`, `class`, `disabled`, and so on) plus `text`, `actionText`,
`cancelText` (default `Cancel`) and `seconds` (default 5). The parent can
call `cancel()` through a template ref, for example when a dropdown that
holds the button closes.

Inside a dropdown menu the row stays a daisyUI `menu` item (`li > button`,
like every other dropdown), never a `btn` inside the menu. Such a row uses
the same logic through `useCountdownConfirm()`
(`app/composables/countdown-confirm.ts`) and the same ring
(`UiCountdownRing`, `app/components/ui/CountdownRing.vue`): the row keeps its
`text-error` color, gets a light `bg-error/10` while counting, shows the ring
in place of the icon and Cancel as its text. Example: Delete photo in the
profile photo menu (`Profile/Photo/EditButton.vue`). A new row uses
`UiCountdownMenuButton` (`app/components/ui/CountdownMenuButton.vue`), which
holds all of this: `text`, `actionText`, `iconName`, `@confirm`, `@start`
(to cancel a sibling's countdown) and `@announce` (text for a live region
outside the menu). The menu calls `cancel()` when it closes. Its
`onClickOutside` handler ignores a click with `isTrusted` false: the haptic
feedback of the countdown clicks a hidden switch in the body, and that click
would close the menu and stop the countdown.

The ring is 18 px for `xs` and `sm` buttons and menu rows (9 px number) and
22 px otherwise (11 px number), with a 1.5 px stroke, so the number never
touches the ring.

Places that use the button now: Delete Account on Security
(`pages/profile/security.vue`) and in the withdrawn consent block
(`Profile/Security/PrivacyConsent.vue`), Delete on a provider key card
(`Profile/Keys/ProviderKeyCard.vue`) and on the Cloudflare gateway
credentials (`Profile/Keys/CloudflareGateway.vue`), Delete version and
Delete artifact in the artifact panel menu (`Chat/Artifact/Detail.client.vue`)
and Delete vN in the document preview (`Chat/DocumentPreview.vue`).

When to still show a dialog as well: only when the user must read something
new before the action, for example a warning that the key is used by live
skill uploads. The countdown runs first, then the dialog explains the extra
consequence. A dialog that only asks "Are you sure?" is replaced by the
countdown.

Older Remove and Delete buttons that still open `useConfirm()` dialogs move
to the countdown button when their component is next changed.
