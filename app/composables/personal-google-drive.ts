/**
 * Whether files can be picked in Google Drive, pasted as a link or saved to
 * it here. All three run on the person's own connection to Besidka's Google
 * app, so an organization's space never has them (BES-828).
 */
export function usePersonalGoogleDrive() {
  const spaceId = useSpaceId()
  const googleDriveFeature = useFeature('google.drive')

  return computed<boolean>(() => {
    return !spaceId.value && googleDriveFeature.value.active
  })
}
