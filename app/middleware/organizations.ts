/** Hides the page from people without the feature and without a membership. */
export default defineNuxtRouteMiddleware(async () => {
  const { features, refreshFeatures } = useFeatures()
  const hasOrganizations = useHasOrganizations()

  if (import.meta.client && !features.value) {
    await refreshFeatures()
  }

  if (hasOrganizations.value) {
    return
  }

  return abortNavigation(createError({
    statusCode: 404,
    statusMessage: 'Page not found',
    fatal: true,
  }))
})
