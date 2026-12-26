import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ARTIFACT_CONSENT_VERSION } from '#shared/utils/artifact-consent'
import type { LegalConsentState } from '#shared/types/legal-consent.d'
import {
  readConsentRefusal,
  useLegalConsent,
} from '../../../app/composables/legal-consent'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  useErrorMessage: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.useErrorMessage)

function consentState(
  overrides: Partial<LegalConsentState> = {},
): LegalConsentState {
  return {
    currentVersion: '2026-11-a',
    status: 'current',
    termsAcceptedAt: '2026-11-01T00:00:00.000Z',
    termsVersion: '2026-11-a',
    ageConfirmedAt: '2026-11-01T00:00:00.000Z',
    sensitiveContentConsentAt: '2026-11-01T00:00:00.000Z',
    sensitiveContentConsentVersion: '2026-11-a',
    sensitiveContentConsentWithdrawnAt: null,
    transfers: [
      {
        providerId: 'deepseek',
        label: 'DeepSeek',
        country: 'China',
        consentedAt: null,
        withdrawnAt: null,
        isGranted: false,
      },
      {
        providerId: 'moonshotai',
        label: 'Moonshot AI',
        country: 'Singapore',
        consentedAt: null,
        withdrawnAt: null,
        isGranted: false,
      },
      {
        providerId: 'qwen',
        label: 'Qwen',
        country: 'Singapore',
        consentedAt: '2026-11-01T00:00:00.000Z',
        withdrawnAt: null,
        isGranted: true,
      },
    ],
    ...overrides,
  }
}

describe('useLegalConsent', () => {
  beforeEach(() => {
    const consent = useLegalConsent()

    consent.bindUser(null)
    consent.reset()
    mocks.fetch.mockReset()
    mocks.useErrorMessage.mockReset()
  })

  it('lets a send through without a dialog when consent is current',
    async () => {
      mocks.fetch.mockResolvedValue(consentState())

      const consent = useLegalConsent()

      expect(await consent.ensureSendConsent('openai')).toBe(true)
      expect(consent.isConsentModalOpen.value).toBe(false)
      expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/profiles/consent')
    })

  it('opens the consent dialog and waits for the answer', async () => {
    mocks.fetch.mockResolvedValue(consentState({ status: 'missing' }))

    const consent = useLegalConsent()
    const result = consent.ensureSendConsent('openai')

    await flushPromises()

    expect(consent.isConsentModalOpen.value).toBe(true)

    consent.resolveConsentModal(false)

    expect(await result).toBe(false)
    expect(consent.isConsentModalOpen.value).toBe(false)
  })

  it('continues to the send after the user consents', async () => {
    mocks.fetch.mockResolvedValue(consentState({ status: 'withdrawn' }))

    const consent = useLegalConsent()
    const result = consent.ensureSendConsent(null)

    await flushPromises()
    consent.resolveConsentModal(true)

    expect(await result).toBe(true)
  })

  it('asks for a transfer consent before a DeepSeek send', async () => {
    mocks.fetch.mockResolvedValue(consentState())

    const consent = useLegalConsent()
    const result = consent.ensureSendConsent('deepseek')

    await flushPromises()

    expect(consent.transferRequest.value).toEqual({
      providerId: 'deepseek',
      context: 'send',
    })

    consent.resolveTransferModal(false)

    expect(await result).toBe(false)
  })

  it('needs no transfer dialog once that transfer is granted', async () => {
    mocks.fetch.mockResolvedValue(consentState())

    const consent = useLegalConsent()

    expect(await consent.ensureSendConsent('qwen')).toBe(true)
    expect(consent.transferRequest.value).toBeNull()
  })

  it('asks for the transfer consent when a key is added', async () => {
    mocks.fetch.mockResolvedValue(consentState())

    const consent = useLegalConsent()
    const result = consent.ensureTransferConsent('moonshotai', 'key')

    await flushPromises()

    expect(consent.transferRequest.value).toEqual({
      providerId: 'moonshotai',
      context: 'key',
    })

    consent.resolveTransferModal(true)

    expect(await result).toBe(true)
  })

  it('leaves the decision to the server when the status cannot load',
    async () => {
      mocks.fetch.mockRejectedValue(new Error('offline'))

      const consent = useLegalConsent()

      expect(await consent.ensureSendConsent('deepseek')).toBe(true)
    })

  it('posts both boxes with the version it showed', async () => {
    mocks.fetch.mockResolvedValueOnce(consentState({ status: 'missing' }))
    mocks.fetch.mockResolvedValueOnce(consentState())

    const consent = useLegalConsent()

    await consent.load({ force: true })

    expect(await consent.giveConsent()).toBe(true)
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      '/api/v1/profiles/consent',
      {
        method: 'POST',
        body: {
          version: '2026-11-a',
          acceptTerms: true,
          confirmAge: true,
          sensitiveContentConsent: true,
        },
      },
    )
    expect(consent.isCurrent.value).toBe(true)
  })

  it('shows the server error and keeps the state when saving fails',
    async () => {
      mocks.fetch.mockResolvedValueOnce(consentState({ status: 'current' }))
      mocks.fetch.mockRejectedValueOnce(new Error('Forbidden'))

      const consent = useLegalConsent()

      await consent.load({ force: true })

      expect(await consent.withdrawConsent()).toBe(false)
      expect(mocks.useErrorMessage).toHaveBeenCalled()
      expect(consent.isCurrent.value).toBe(true)
    })

  describe('per-user cache', () => {
    it('never reuses another user\'s state', async () => {
      mocks.fetch.mockResolvedValueOnce(consentState())
      mocks.fetch.mockResolvedValueOnce(consentState({ status: 'missing' }))

      const consent = useLegalConsent()

      consent.bindUser('user-1')
      await consent.load()

      expect(consent.isCurrent.value).toBe(true)

      consent.bindUser('user-2')

      expect(consent.state.value).toBeNull()

      const result = consent.ensureSendConsent('openai')

      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledTimes(2)
      expect(consent.isConsentModalOpen.value).toBe(true)

      consent.resolveConsentModal(false)

      expect(await result).toBe(false)
    })

    it('discards a response that arrives after the user changed',
      async () => {
        let resolveFirst: (value: LegalConsentState) => void = () => {}

        mocks.fetch.mockImplementationOnce(() => {
          return new Promise((resolve) => {
            resolveFirst = resolve
          })
        })

        const consent = useLegalConsent()

        consent.bindUser('user-1')

        const pending = consent.load()

        consent.bindUser('user-2')
        resolveFirst(consentState())

        expect(await pending).toBeNull()
        expect(consent.state.value).toBeNull()
      })

    it('clears the state and refuses an open dialog on sign-out',
      async () => {
        mocks.fetch.mockResolvedValue(consentState({ status: 'missing' }))

        const consent = useLegalConsent()

        consent.bindUser('user-1')

        const result = consent.ensureSendConsent('openai')

        await flushPromises()

        expect(consent.isConsentModalOpen.value).toBe(true)

        consent.bindUser(null)

        expect(await result).toBe(false)
        expect(consent.state.value).toBeNull()
        expect(consent.isConsentModalOpen.value).toBe(false)
      })

    it('keeps the cache while the same user stays signed in', async () => {
      mocks.fetch.mockResolvedValue(consentState())

      const consent = useLegalConsent()

      consent.bindUser('user-1')
      await consent.load()
      consent.bindUser('user-1')
      await consent.load()

      expect(mocks.fetch).toHaveBeenCalledTimes(1)
    })
  })

  describe('voice transfer consent', () => {
    it('holds recordings to DeepSeek until the state is loaded', async () => {
      const consent = useLegalConsent()

      expect(consent.isVoiceTransferGranted('deepseek')).toBe(false)
      expect(consent.isVoiceTransferGranted('openai')).toBe(true)

      mocks.fetch.mockResolvedValue(consentState())
      await consent.load()

      expect(consent.isVoiceTransferGranted('deepseek')).toBe(false)
      expect(consent.isVoiceTransferGranted('openai')).toBe(true)
    })

    it('sends the voice purpose when it is given and withdrawn', async () => {
      mocks.fetch.mockResolvedValue(consentState())

      const consent = useLegalConsent()

      await consent.giveTransferConsent('qwen', 'voice')
      await consent.withdrawTransferConsent('qwen', 'voice')

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/consent/transfers',
        {
          method: 'POST',
          body: { provider: 'qwen', purpose: 'voice', transferConsent: true },
        },
      )
      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/consent/transfers/withdraw',
        { method: 'POST', body: { provider: 'qwen', purpose: 'voice' } },
      )
    })
  })

  describe('artifact consents (BES-740)', () => {
    it('is not granted before the state is loaded', () => {
      expect(useLegalConsent().isArtifactConsentGranted('storage'))
        .toBe(false)
    })

    it('reads each purpose on its own', async () => {
      mocks.fetch.mockResolvedValue(consentState({
        artifacts: [
          {
            purpose: 'storage',
            consentedAt: '2026-12-26T00:00:00.000Z',
            withdrawnAt: null,
            isGranted: true,
          },
          {
            purpose: 'ai',
            consentedAt: null,
            withdrawnAt: null,
            isGranted: false,
          },
        ],
      }))

      const consent = useLegalConsent()

      await consent.load()

      expect(consent.isArtifactConsentGranted('storage')).toBe(true)
      expect(consent.isArtifactConsentGranted('ai')).toBe(false)
    })

    it('sends the version of the text with a consent', async () => {
      mocks.fetch.mockResolvedValue(consentState())

      const consent = useLegalConsent()

      await consent.giveArtifactConsent('storage')
      await consent.withdrawArtifactConsent('ai')

      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/consent/artifacts',
        {
          method: 'POST',
          body: {
            purpose: 'storage',
            version: ARTIFACT_CONSENT_VERSION,
            artifactConsent: true,
          },
        },
      )
      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/profiles/consent/artifacts/withdraw',
        { method: 'POST', body: { purpose: 'ai' } },
      )
    })
  })

  describe('server refusals', () => {
    it('reads the code from a structured error', () => {
      const refusal = readConsentRefusal(Object.assign(new Error('Forbidden'), {
        statusCode: 403,
        data: {
          data: {
            code: 'TRANSFER_CONSENT_REQUIRED',
            provider: 'deepseek',
          },
        },
      }))

      expect(refusal).toEqual({
        code: 'TRANSFER_CONSENT_REQUIRED',
        provider: 'deepseek',
      })
    })

    it('reads the code from a chat transport error body', () => {
      const refusal = readConsentRefusal(new Error(JSON.stringify({
        message: 'Consent is required',
        data: { code: 'LEGAL_CONSENT_REQUIRED' },
      })))

      expect(refusal.code).toBe('LEGAL_CONSENT_REQUIRED')
    })

    it('reloads the state and opens the consent dialog', async () => {
      mocks.fetch.mockResolvedValue(consentState({ status: 'withdrawn' }))

      const consent = useLegalConsent()

      await consent.load()
      mocks.fetch.mockClear()

      const isHandled = await consent.handleConsentError(
        Object.assign(new Error('Forbidden'), {
          statusCode: 403,
          data: { code: 'LEGAL_CONSENT_REQUIRED' },
        }),
      )

      expect(isHandled).toBe(true)
      expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/profiles/consent')
      expect(consent.isConsentModalOpen.value).toBe(true)
    })

    it('opens the transfer dialog for the named provider', async () => {
      mocks.fetch.mockResolvedValue(consentState())

      const consent = useLegalConsent()
      const isHandled = await consent.handleConsentError(new Error(
        JSON.stringify({
          data: { code: 'TRANSFER_CONSENT_REQUIRED', provider: 'qwen' },
        }),
      ))

      expect(isHandled).toBe(true)
      expect(consent.transferRequest.value).toEqual({
        providerId: 'qwen',
        context: 'send',
      })
    })

    it('opens the voice wording for a refused recording', async () => {
      mocks.fetch.mockResolvedValue(consentState())

      const consent = useLegalConsent()
      const isHandled = await consent.handleConsentError(new Error(
        JSON.stringify({
          data: {
            code: 'TRANSFER_CONSENT_REQUIRED',
            provider: 'deepseek',
            purpose: 'voice',
          },
        }),
      ))

      expect(isHandled).toBe(true)
      expect(consent.transferRequest.value).toEqual({
        providerId: 'deepseek',
        context: 'voice',
      })
    })

    it('leaves other errors to the caller', async () => {
      const consent = useLegalConsent()

      expect(await consent.handleConsentError(new Error('Network down')))
        .toBe(false)
      expect(consent.isConsentModalOpen.value).toBe(false)
    })
  })
})
