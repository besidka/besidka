import { GOOGLE_DRIVE_PICK_QUERY_KEY } from '#shared/utils/google-drive-pick'
import {
  clearGoogleDrivePickDraft,
} from '~/composables/google-drive-pick-return'

export default defineNuxtPlugin((): void => {
  const isPickReturn = new URLSearchParams(window.location.search)
    .has(GOOGLE_DRIVE_PICK_QUERY_KEY)

  if (isPickReturn) {
    return
  }

  clearGoogleDrivePickDraft()
})
