# Profile photo (BES-590)

Users can upload their own profile photo on the profile pages, from a chat
(the `set_profile_photo` Besidka tool) or over MCP, and delete it with
`delete_profile_photo`. Before this, `users.image` only held the Google or
GitHub avatar URL that OAuth sign-in stored.

## Where things live

| Part | File |
| --- | --- |
| Limits, path helpers, media types | `shared/utils/profile-avatar.ts` |
| Store, crop, delete, serve | `server/utils/profile-avatar/store.ts` |
| Rate limit | `server/utils/profile-avatar/rate-limit.ts` |
| Tool input (file id or base64) | `server/utils/profile-avatar/tool-input.ts` |
| Routes | `server/api/v1/profiles/avatar/` (`index.put`, `index.delete`, `[name].get`) |
| Tools | `server/utils/besidka-tools/tools/{set,delete}-profile-photo.ts`, shims in `server/mcp/tools/` |
| Pencil button and menu | `app/components/Profile/Photo/EditButton.vue` |
| Dialog (pick, crop, progress) | `app/components/ui/ImageUpload/Modal.client.vue`, shared with the organization logo, wrapped by `app/components/Profile/Photo/Modal.client.vue` |
| Cropper | `app/components/Profile/Photo/Cropper.client.vue`, math in `app/utils/avatar-crop.ts` |
| Browser re-encode | `app/utils/profile-photo-image.ts` |
| Shared state | `app/composables/profile-photo-modal.ts` |

## Storage

- One `files` row with `source = 'avatar'` and the R2 object at
  `avatars/<userId>/<uuid>.<png|jpg|webp>`. `source` is an app-level enum on a
  text column, so no migration.
- It counts toward the one storage allowance as its own category,
  `profilePhoto` ("Profile photo" on the Storage page, shown only when there
  is a photo; Manage opens the dialog). See `docs/storage.md`.
- `expires_at` is null: retention never removes it, and
  `recomputeUserFileExpiry` skips it.
- It is in no file list (`isListedFile` excludes `avatar`), and the generic
  file delete routes cannot delete it (`findOwnedStorageKey` skips it). Only
  the avatar routes and tools and the account purge delete it.
- A new photo is saved first, then `users.image` is set to
  `/api/v1/profiles/avatar/<name>`, then the older photo rows and objects are
  deleted. A failed step deletes the new row and keeps the old photo.
- `users.image` is updated through Better Auth's internal adapter, so the
  session copies in KV change too; the client then calls
  `fetchSession({ disableCookieCache: true })`. After a chat reply in which
  `besidka__set_profile_photo` or `besidka__delete_profile_photo` finished,
  the chat does the same (`hasProfilePhotoToolResult`), so the new photo
  shows without a reload.
- After a new photo is saved, `users.image` is read again and every avatar
  row it does not point to is deleted. When two uploads overlap, the one
  that set `image` last keeps its photo.
- Rows and objects stay consistent: the R2 objects are deleted first (one
  retry), and the `files` rows only after that, so storage never counts less
  than R2 holds. When R2 still fails while replacing a photo, the old row
  stays (logged as `replacedLeft`) and the next photo change or delete tries
  it again. Delete photo deletes the photos before it clears `users.image`;
  when R2 fails, nothing changes and the user gets 503 "The photo could not
  be deleted" with "Try again in a moment".

## Upload and crop

- PNG, JPEG or WebP, at most 5 MB. The server checks the bytes' signature
  (`sniffProfileAvatarMediaType`) and refuses a mismatch with the declared
  type, and checks the storage left before reading the body.
- In the dialog the browser redraws the image on a canvas
  (`createImageBitmap` with `imageOrientation: 'from-image'`), which applies
  the EXIF rotation and drops all metadata, location included, before upload.
- The server strips metadata again on every path (dialog, chat tool, MCP)
  in `stripProfileAvatarMetadata`
  (`server/utils/profile-avatar/strip-metadata.ts`), without decoding pixels:
  JPEG drops APP1 (EXIF, XMP), APP3 to APP13 (IPTC), APP15 and comments and
  keeps APP0, the ICC profile (APP2) and Adobe (APP14), and writes back a
  minimal APP1 with only the orientation when the photo had one (2 to 8), so
  a camera photo is not shown sideways; PNG drops `eXIf`, `tEXt`, `iTXt`,
  `zTXt` and `tIME`; WebP drops `EXIF` and `XMP ` and clears their `VP8X`
  flags. A file whose structure cannot be walked is refused (415, "This image
  could not be read").
- Drag and drop works like the chat input: while the dialog is open on a
  desktop, dragging a file anywhere over the window shows the shared
  full-window drop area (`ChatInput/Files/DropZone.client.vue` with
  `:teleport="false"`, rendered inside the `<dialog>` because the top layer
  would cover an overlay in `body`), so a drop anywhere picks the photo and
  the browser never opens the file instead. A drop on the crop screen
  replaces the photo. While files are over it, the drop zone emits `active`
  and the dialog hides its box and drops its dimmed backdrop, so the screen
  looks exactly like the chat input's drop area: the blurred page and the
  drop text, nothing else.
- The crop starts at the full photo: the largest centered square, so a
  square photo loses nothing. The Full photo button (maximize icon) under the
  photo returns to that and to zoom 1. The stage has a 16 px inner margin
  (24 px on touch screens) so the corner handles of a full crop stay
  visible and tappable.
- Zoom keeps the frame's size on the screen (`zoomCrop`): zooming in always
  cuts a smaller part of the photo and zooming out a larger one, around the
  frame's center, and the frame's `aria-valuenow` (percent of the photo's
  short side) follows.
- Handles: with a mouse, eight 28 px handles and a 48 px smallest frame. On
  a touch screen (`pointer: coarse`), only the four corner handles, each a
  48 px tap area, and a 96 px smallest frame, so the handles never overlap
  and the middle stays free to drag. The zoom buttons sit `gap-4` apart so
  their 48 px tap areas do not overlap.
- Crop is offered only when the plan has image transforms
  (`hasImageTransformsInPlan`, VIP or a DB entitlement). The crop is drawn in
  the browser (at most 1024 px square), then the server resizes it to a
  512 px WebP with the Images binding, using one reserved transform slot.
  Without the plan the photo is stored as sent, after the browser re-encode.
- Rate limit, shared by upload, delete and the tools: 5 a minute and 20 an
  hour per user, in KV, denied when KV fails (429 with `Retry-After`).

## Serving

- `GET /api/v1/profiles/avatar/<name>` serves only the signed-in owner's
  photo: `private, max-age=31536000, immutable` (the name is random, a new
  photo gets a new name), `nosniff`, `Content-Security-Policy: sandbox`.
- In a shared chat the author's photo goes through the existing share avatar
  route `/api/v1/shared/<slug>/avatar`, which now also serves an uploaded
  photo. Visitors never get the owner route.

## Tools

- `set_profile_photo`: `fileId` (an image the user owns; Google content and
  connector images are refused) or `imageBase64`, exactly one. Same legal
  consent (`requireLegalConsent`), size, type, storage and rate checks as
  the upload route, no crop; metadata is stripped on the server
  as above. MCP's 512 KiB request body cap means about 360 KB
  of image over base64; clients such as Claude.ai cannot pass the bytes of a
  dropped image to a remote tool, so there the user uploads in Besidka.
- `delete_profile_photo`: `confirm: true`. Under `data:delete` on MCP.
- Both are in the ask-every-time tier in chats (a new photo deletes the
  previous one), and `set_profile_photo` is under `settings:write` on MCP.

## Deleting in the UI

Delete photo is in the pencil menu and in the dialog. Both use
`UiCountdownButton` (`docs/ui/remove-vs-delete.md`): the action is Delete,
not Remove, because the photo cannot be restored. In the menu, Change photo
and Delete photo are both `btn-sm` ghost buttons of the same height. The
menu closes on outside clicks only when the click is trusted: the haptics
library (`web-haptics`) clicks a hidden label on `document.body` while the
countdown runs, and that synthetic click used to close the menu and cancel
the countdown (BES-592).
