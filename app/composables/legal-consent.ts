import type {
  LegalConsentState,
  ProviderTransferConsentState,
  TransferConsentProviderId,
} from '#shared/types/legal-consent.d'
import type { ArtifactConsentPurpose } from '#shared/utils/artifact-consent'
import { ARTIFACT_CONSENT_VERSION } from '#shared/utils/artifact-consent'
import type { TransferConsentPurpose } from '#shared/utils/legal-consent'
import {
  LEGAL_CONSENT_ERROR_CODE,
  TRANSFER_CONSENT_ERROR_CODE,
  isTransferConsentProviderId,
} from '#shared/utils/legal-consent'
import { parseError } from 'evlog'

export type TransferConsentContext = 'key' | 'send' | 'voice'

export interface TransferConsentRequest {
  providerId: TransferConsentProviderId
  context: TransferConsentContext
}

const LEGAL_CONSENT_STALE_AFTER_MS = 60_000

interface ConsentRefusal {
  code: string | undefined
  provider: string | undefined
  purpose?: TransferConsentPurpose
}

function readPurpose(value: unknown): TransferConsentPurpose | undefined {
  return value === 'voice' || value === 'chat' ? value : undefined
}

function readRefusalBody(body: unknown): ConsentRefusal {
  const record = (body ?? {}) as {
    code?: unknown
    data?: { code?: unknown, provider?: unknown, purpose?: unknown }
  }
  const code = record.code ?? record.data?.code
  const provider = record.data?.provider

  return {
    code: typeof code === 'string' ? code : undefined,
    provider: typeof provider === 'string' ? provider : undefined,
    purpose: readPurpose(record.data?.purpose),
  }
}

/**
 * Reads the consent refusal code from a `$fetch` error, or from the JSON body
 * that the chat transport puts into a plain `Error` message.
 */
export function readConsentRefusal(exception: unknown): ConsentRefusal {
  const parsedException = parseError(exception)

  if (parsedException.code) {
    return {
      code: parsedException.code,
      provider: typeof parsedException.data?.provider === 'string'
        ? parsedException.data.provider
        : undefined,
      purpose: readPurpose(parsedException.data?.purpose),
    }
  }

  const responseBody = (exception as { data?: unknown } | null)?.data

  if (responseBody && typeof responseBody === 'object') {
    const refusal = readRefusalBody(responseBody)

    if (refusal.code) {
      return refusal
    }
  }

  if (
    !(exception instanceof Error)
    || !exception.message.trim().startsWith('{')
  ) {
    return { code: undefined, provider: undefined }
  }

  try {
    return readRefusalBody(JSON.parse(exception.message))
  } catch {
    return { code: undefined, provider: undefined }
  }
}

let consentResolver: ((isGranted: boolean) => void) | null = null
let transferResolver: ((isGranted: boolean) => void) | null = null
let loadedAt = 0

export function useLegalConsent() {
  const state = useState<LegalConsentState | null>(
    'legal-consent:state',
    () => null,
  )
  const isConsentModalOpen = useState<boolean>(
    'legal-consent:modal-open',
    () => false,
  )
  const transferRequest = useState<TransferConsentRequest | null>(
    'legal-consent:transfer-request',
    () => null,
  )
  const isSaving = useState<boolean>(
    'legal-consent:is-saving',
    () => false,
  )
  const boundUserId = useState<string | null>(
    'legal-consent:bound-user-id',
    () => null,
  )
  const stateUserId = useState<string | null>(
    'legal-consent:state-user-id',
    () => null,
  )

  const isCurrent = computed<boolean>(() => {
    return state.value?.status === 'current'
  })

  function applyState(nextState: LegalConsentState) {
    state.value = nextState
    stateUserId.value = boundUserId.value
    loadedAt = Date.now()
  }

  /**
   * Drops the cached consent state and settles any open dialog as refused,
   * so nothing one user saw or answered is reused for the next one.
   */
  function reset() {
    consentResolver?.(false)
    consentResolver = null
    transferResolver?.(false)
    transferResolver = null
    state.value = null
    stateUserId.value = null
    isConsentModalOpen.value = false
    transferRequest.value = null
    loadedAt = 0
  }

  function bindUser(userId: string | null) {
    if (boundUserId.value === userId) {
      return
    }

    boundUserId.value = userId
    reset()
  }

  async function load(options: { force?: boolean } = {}) {
    if (state.value && stateUserId.value !== boundUserId.value) {
      reset()
    }

    const isFresh = state.value
      && Date.now() - loadedAt < LEGAL_CONSENT_STALE_AFTER_MS

    if (isFresh && !options.force) {
      return state.value
    }

    const requestedForUserId = boundUserId.value

    try {
      const response = await $fetch('/api/v1/profiles/consent')

      if (requestedForUserId !== boundUserId.value) {
        return null
      }

      if (response?.status) {
        applyState(response)
      }
    } catch {
      return state.value
    }

    return state.value
  }

  function findTransfer(
    providerId: TransferConsentProviderId,
  ): ProviderTransferConsentState | undefined {
    return state.value?.transfers.find((transfer) => {
      return transfer.providerId === providerId
    })
  }

  function isTransferGranted(providerId: string | null | undefined): boolean {
    if (!isTransferConsentProviderId(providerId)) {
      return true
    }

    return findTransfer(providerId)?.isGranted === true
  }

  /**
   * Whether recordings may go to `providerId` (BES-608): `true` for a
   * provider that needs no transfer consent. For DeepSeek and Qwen it fails
   * closed while the consent state is not loaded, so nothing is recorded
   * before the dialog; callers load the state first.
   */
  function isVoiceTransferGranted(
    providerId: string | null | undefined,
  ): boolean {
    if (!isTransferConsentProviderId(providerId)) {
      return true
    }

    if (!state.value) {
      return false
    }

    return findTransfer(providerId)?.isVoiceGranted === true
  }

  /**
   * Whether the person consented to one use of artifacts (BES-740). It stays
   * false while the state is not loaded, so nothing is saved or sent before
   * the answer is known.
   */
  function isArtifactConsentGranted(purpose: ArtifactConsentPurpose): boolean {
    return state.value?.artifacts?.some((consent) => {
      return consent.purpose === purpose && consent.isGranted
    }) === true
  }

  function showConsentModal() {
    consentResolver?.(false)
    consentResolver = null
    isConsentModalOpen.value = true
  }

  function openConsentModal(): Promise<boolean> {
    showConsentModal()

    return new Promise((resolve) => {
      consentResolver = resolve
    })
  }

  function resolveConsentModal(isGranted: boolean) {
    isConsentModalOpen.value = false

    const resolve = consentResolver

    consentResolver = null
    resolve?.(isGranted)
  }

  function showTransferModal(request: TransferConsentRequest) {
    transferResolver?.(false)
    transferResolver = null
    transferRequest.value = request
  }

  function openTransferModal(
    request: TransferConsentRequest,
  ): Promise<boolean> {
    showTransferModal(request)

    return new Promise((resolve) => {
      transferResolver = resolve
    })
  }

  /**
   * Turns a server refusal into the matching dialog: a 403 whose error code
   * marks a missing consent reloads the consent state and opens the consent
   * or transfer dialog. Returns `true` when the error was such a refusal, so
   * the caller shows the dialog instead of an error message. The caller's
   * action is not retried; the user repeats it after consenting.
   */
  async function handleConsentError(exception: unknown): Promise<boolean> {
    const refusal = readConsentRefusal(exception)

    if (refusal.code === LEGAL_CONSENT_ERROR_CODE) {
      await load({ force: true })
      showConsentModal()

      return true
    }

    const providerId = refusal.provider

    if (
      refusal.code !== TRANSFER_CONSENT_ERROR_CODE
      || !isTransferConsentProviderId(providerId)
    ) {
      return false
    }

    await load({ force: true })
    showTransferModal({
      providerId,
      context: refusal.purpose === 'voice' ? 'voice' : 'send',
    })

    return true
  }

  function resolveTransferModal(isGranted: boolean) {
    transferRequest.value = null

    const resolve = transferResolver

    transferResolver = null
    resolve?.(isGranted)
  }

  async function ensureTransferConsent(
    providerId: string | null | undefined,
    context: TransferConsentContext,
  ): Promise<boolean> {
    if (!isTransferConsentProviderId(providerId)) {
      return true
    }

    const loadedState = await load()

    if (!loadedState || isTransferGranted(providerId)) {
      return true
    }

    return await openTransferModal({ providerId, context })
  }

  /**
   * Resolves `true` when a message may be sent with the key of
   * `keyOwnerId`: the Terms and sensitive-information consent are current,
   * and the provider's transfer consent exists when it needs one. Opens the
   * matching dialog otherwise. A failed status read lets the send through;
   * the server refuses it with a 403 if consent is really missing.
   */
  async function ensureSendConsent(
    keyOwnerId: string | null | undefined,
  ): Promise<boolean> {
    const loadedState = await load()

    if (!loadedState) {
      return true
    }

    if (!isCurrent.value && !await openConsentModal()) {
      return false
    }

    return await ensureTransferConsent(keyOwnerId, 'send')
  }

  async function runSave(request: () => Promise<LegalConsentState>) {
    isSaving.value = true

    try {
      applyState(await request())

      return true
    } catch (exception) {
      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to save your choice',
        parsedException.why,
      )

      return false
    } finally {
      isSaving.value = false
    }
  }

  async function giveConsent(): Promise<boolean> {
    const version = state.value?.currentVersion
      ?? (await load({ force: true }))?.currentVersion

    if (!version) {
      useErrorMessage('Failed to load the consent text version')

      return false
    }

    return await runSave(() => {
      return $fetch('/api/v1/profiles/consent', {
        method: 'POST',
        body: {
          version,
          acceptTerms: true,
          confirmAge: true,
          sensitiveContentConsent: true,
        },
      })
    })
  }

  async function withdrawConsent(): Promise<boolean> {
    return await runSave(() => {
      return $fetch('/api/v1/profiles/consent/withdraw', {
        method: 'POST',
      })
    })
  }

  async function giveTransferConsent(
    providerId: TransferConsentProviderId,
    purpose: TransferConsentPurpose = 'chat',
  ): Promise<boolean> {
    return await runSave(() => {
      return $fetch('/api/v1/profiles/consent/transfers', {
        method: 'POST',
        body: {
          provider: providerId,
          purpose,
          transferConsent: true,
        },
      })
    })
  }

  async function withdrawTransferConsent(
    providerId: TransferConsentProviderId,
    purpose: TransferConsentPurpose = 'chat',
  ): Promise<boolean> {
    return await runSave(() => {
      return $fetch('/api/v1/profiles/consent/transfers/withdraw', {
        method: 'POST',
        body: {
          provider: providerId,
          purpose,
        },
      })
    })
  }

  async function giveArtifactConsent(
    purpose: ArtifactConsentPurpose,
  ): Promise<boolean> {
    return await runSave(() => {
      return $fetch('/api/v1/profiles/consent/artifacts', {
        method: 'POST',
        body: {
          purpose,
          version: ARTIFACT_CONSENT_VERSION,
          artifactConsent: true,
        },
      })
    })
  }

  async function withdrawArtifactConsent(
    purpose: ArtifactConsentPurpose,
  ): Promise<boolean> {
    return await runSave(() => {
      return $fetch('/api/v1/profiles/consent/artifacts/withdraw', {
        method: 'POST',
        body: { purpose },
      })
    })
  }

  return {
    state,
    isCurrent,
    isSaving,
    isConsentModalOpen,
    transferRequest,
    load,
    reset,
    bindUser,
    findTransfer,
    isTransferGranted,
    isVoiceTransferGranted,
    openTransferModal,
    openConsentModal,
    handleConsentError,
    resolveConsentModal,
    resolveTransferModal,
    ensureSendConsent,
    ensureTransferConsent,
    giveConsent,
    withdrawConsent,
    giveTransferConsent,
    withdrawTransferConsent,
    isArtifactConsentGranted,
    giveArtifactConsent,
    withdrawArtifactConsent,
  }
}
