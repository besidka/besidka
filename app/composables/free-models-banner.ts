import type { FreeModelBanner } from '#shared/utils/site-offers'
import { parseModelSelection } from '#shared/utils/model-selection'

interface ShownFreeModelBanner extends FreeModelBanner {
  names: string[]
}

/**
 * Announces an open offer above the chats (BES-805). The server lists only
 * offers that are open now, and the marks of the picker come from the same
 * answer, so both always agree. It waits for the keys and the settings, because
 * a person whose key pays, or who closed it before, must not see it for a
 * moment.
 */
export function useFreeModelsBanner() {
  const { freeModelBanners, shownFreeModels } = useFreeAccess()
  const { savedKeyProviderIds } = useUserKeys()
  const { isReady } = useStarterModelReadiness()
  const { isSettingsLoaded, dismissedOfferIds, dismissOffer }
    = useUserSetting()
  const { notice: legalNotice } = useLegalNoticeBanner()
  const isBannerClosed = useNoticeBannerClosed()
  const { selection } = useUserModel()

  const shownModelKeys = computed<string[]>(() => {
    return shownFreeModels.value.map(toFreeModelKey)
  })

  const banner = computed<ShownFreeModelBanner | null>(() => {
    if (
      !isReady.value
      || !savedKeyProviderIds.value
      || !isSettingsLoaded.value
      || legalNotice.value
      || isBannerClosed.value
    ) {
      return null
    }

    for (const offer of freeModelBanners.value) {
      const modelKeys = offer.modelKeys.filter((key) => {
        return shownModelKeys.value.includes(key)
      })

      if (
        modelKeys.length
        && !dismissedOfferIds.value.includes(offer.offerId)
      ) {
        return { ...offer, modelKeys, names: modelKeys.map(getFreeModelName) }
      }
    }

    return null
  })

  const text = computed<string>(() => {
    return banner.value ? describeFreeBanner(banner.value) : ''
  })

  /** Empty while the chat already uses a model of the banner. */
  const tryLabel = computed<string>(() => {
    const { modelKeys = [], names = [] } = banner.value ?? {}
    const { modelId } = selection.value
    const gatewayId = selection.value.source === 'gateway'
      ? selection.value.gatewayId
      : null

    if (
      !names.length
      || modelKeys.includes(toFreeModelKey({ gatewayId, modelId }))
    ) {
      return ''
    }

    return names.length > 1 ? `Try ${names[0]}` : 'Try it'
  })

  async function dismiss(): Promise<void> {
    if (!banner.value) {
      return
    }

    const { offerId } = banner.value

    isBannerClosed.value = true
    await dismissOffer(offerId)
  }

  async function tryModel(): Promise<void> {
    const [modelKey] = banner.value?.modelKeys ?? []

    if (!modelKey) {
      return
    }

    selection.value = parseModelSelection(modelKey, modelKey)
    requestPersistence()
    useSuccessMessage(`${getFreeModelName(modelKey)} is selected`)
    await dismiss()
  }

  return { banner, text, tryLabel, tryModel, dismiss }
}
