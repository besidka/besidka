const COLOR_MODE_STORAGE_KEY = 'nuxt-color-mode'
const RECEIPT_DELAY_MS = 150
const RECEIPT_TIMEOUT_MS = 5000
const DEFERRED_WRITE_TIMEOUT_MS = 1000

interface ConsentReceipt {
  id: string
  date: string
  revision: number
  granted: string[]
  denied: string[]
  changed: string[]
}

function purgeColorModeStorage(): void {
  try {
    window.localStorage.removeItem(COLOR_MODE_STORAGE_KEY)
    document.cookie = `${COLOR_MODE_STORAGE_KEY}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  } catch (exception) {
    void exception
  }
}

async function sendConsentReceipt(receipt: ConsentReceipt): Promise<void> {
  try {
    await $fetch('/api/v1/consents', {
      method: 'POST',
      body: receipt,
      timeout: RECEIPT_TIMEOUT_MS,
    })
  } catch (exception) {
    void exception
  }
}

/**
 * Keeps the color-mode preference out of storage until the user consents
 * to the preferences category. `@nuxtjs/color-mode` does not write on load
 * (`persistOnLoad: false`), so the startup purge only removes a key from an
 * earlier visit. The module writes each change of the theme, and the watcher
 * removes that key again. A change before the page is idle is the exception:
 * the module writes it from its own idle callback, so the purge runs once more
 * from an idle callback that is queued after it.
 */
export default defineNuxtPlugin((nuxtApp): void => {
  const {
    isAllowed,
    onConsentChange,
    consentId,
    consentDate,
  } = useCookieConsent()
  const { flushPending } = usePreferenceStorage()
  const colorMode = useColorMode()
  const config = useRuntimeConfig()

  function persistPreferences(): void {
    try {
      flushPending()
    } catch (exception) {
      void exception
    }

    try {
      window.localStorage.setItem(
        COLOR_MODE_STORAGE_KEY,
        colorMode.preference,
      )
    } catch (exception) {
      void exception
    }
  }

  function purgeWithoutConsent(): void {
    if (!isAllowed('preferences')) {
      purgeColorModeStorage()
    }
  }

  purgeWithoutConsent()
  onNuxtReady(purgeWithoutConsent, { timeout: DEFERRED_WRITE_TIMEOUT_MS })

  onConsentChange(({ granted, denied, changed }): void => {
    if (granted.includes('preferences')) {
      persistPreferences()
    }

    if (denied.includes('preferences')) {
      // The module's cleanup routine already removes declared entries.
      // pending map values remain for in-session continuity — no action needed.
    }

    const id = consentId.value
    const date = consentDate.value
    const payload = { granted, denied, changed }

    if (!id || !date) {
      return
    }

    const cookieConsent = config.public.cookieConsent as {
      revision: number
    }

    // Deferred: useCookie flushes document.cookie on the next tick;
    // sending immediately would race ahead of the consent cookie and
    // break the server-side corroboration (consistent flag).
    setTimeout(async (): Promise<void> => {
      await sendConsentReceipt({
        id,
        date,
        revision: cookieConsent.revision,
        ...payload,
      })

      await nuxtApp.callHook('cookie-consent:receipt-sent', payload)
    }, RECEIPT_DELAY_MS)
  })

  watch(
    () => colorMode.preference,
    purgeWithoutConsent,
    { flush: 'post' },
  )

  const { lastLoginMethod, client } = useAuth()

  watch(lastLoginMethod, (): void => {
    if (!isAllowed('preferences')) {
      client.clearLastUsedLoginMethod?.()
    }
  })
})
