import type { GoogleDataRecipient } from '#shared/utils/google-data-recipient'
import {
  DEVICE_VOICE_ID,
  resolveReadAloudVoice,
} from '#shared/utils/read-aloud'
import type { VoiceInputRouteId } from '#shared/utils/voice-input'
import {
  getVoiceInputRouteKeyProviderId,
  getVoiceInputTransferProviderId,
  resolveVoiceInputModel,
} from '#shared/utils/voice-input'
import { createError } from 'evlog'
import { providers } from '~~/providers'
import type { requireLegalConsent } from '~~/server/utils/legal/consent'
import { assertVoiceTransferConsent } from '~~/server/utils/legal/consent'
import {
  getReadAloudRecipient,
  isDeviceVoiceUsed,
  openSpeechAccess,
} from '~~/server/utils/read-aloud/speech'
import { readVoiceInputSettings } from '~~/server/utils/voice-input/settings'
import { loadDefaultModels } from '~~/server/utils/site/default-models'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { listKeyProviders } from '~~/server/utils/keys/resolver'

type DbClient = ReturnType<typeof useDb>

type LegalConsent = Awaited<ReturnType<typeof requireLegalConsent>>

export interface ChainedVoice {
  /** The read aloud voice, or `DEVICE_VOICE_ID`. */
  id: string
  name: string
  /** Who gets the text of the answers. Null when the device speaks. */
  recipient: GoogleDataRecipient | null
}

function createNoticeError() {
  return createError({
    message: 'Accept the voice notice first',
    status: 409,
    code: 'voice-chat-notice-required',
    why: 'Your voice goes to the provider of the dictation model.',
    fix: 'Read the notice and press Start talking.',
  })
}

async function assertDictationReady(
  db: DbClient,
  scope: KeyScope,
  legalConsent: LegalConsent,
  voiceLog: Record<string, unknown>,
  shownModelId?: string,
): Promise<void> {
  const settings = await readVoiceInputSettings(db, scope.userId)
  const keyProviders = await listKeyProviders({ db, scope })
  const defaultModelId = shownModelId ?? (await loadDefaultModels()).dictation
  const entry = resolveVoiceInputModel(
    providers,
    settings.model,
    (route: VoiceInputRouteId) => {
      return keyProviders.has(getVoiceInputRouteKeyProviderId(route))
    },
    defaultModelId,
  )

  if (!entry) {
    voiceLog.outcome = 'no-dictation-model'

    throw createError({
      message: 'This voice chat needs a dictation model',
      status: 422,
      code: 'voice-chat-no-dictation',
      why: 'No dictation model with a saved key is picked.',
      fix: 'Pick a dictation model in Preferences, or add a key of a '
        + 'provider that has one.',
    })
  }

  voiceLog.dictationModel = entry.model.id
  voiceLog.dictationRoute = entry.route

  if (!settings.noticeAckProviders.includes(entry.route)) {
    voiceLog.outcome = 'notice-required'

    throw createNoticeError()
  }

  assertVoiceTransferConsent(
    legalConsent,
    getVoiceInputTransferProviderId(entry),
  )
}

/**
 * Both halves of a call without a live voice model must work before it
 * starts: the dictation model hears the user, and the read aloud model or
 * the device speaks. Each request of the call checks its half again.
 */
export async function openChainedVoice(input: {
  db: DbClient
  scope: KeyScope
  /** The user has seen who hears and who speaks in a voice chat. */
  isNoticeAccepted: boolean
  /** The models that the page shows. They count when the user saved none. */
  dictationModelId?: string
  readAloudModelId?: string
  legalConsent: LegalConsent
  voiceLog: Record<string, unknown>
}): Promise<ChainedVoice> {
  const { db, scope, isNoticeAccepted, legalConsent, voiceLog } = input

  await assertDictationReady(
    db,
    scope,
    legalConsent,
    voiceLog,
    input.dictationModelId,
  )

  if (!isNoticeAccepted) {
    voiceLog.outcome = 'notice-required'

    throw createNoticeError()
  }

  if (await isDeviceVoiceUsed(db, scope, input.readAloudModelId)) {
    voiceLog.speechModel = DEVICE_VOICE_ID

    return { id: DEVICE_VOICE_ID, name: 'Device voice', recipient: null }
  }

  const speechLog: Record<string, unknown> = {}

  try {
    const { model, settings } = await openSpeechAccess({
      db,
      scope,
      modelId: input.readAloudModelId,
      legalConsent,
      speechLog,
    })
    const voice = resolveReadAloudVoice(model, settings)

    return {
      id: voice.id,
      name: voice.name,
      recipient: getReadAloudRecipient(model),
    }
  } finally {
    voiceLog.speechModel = speechLog.model ?? null
    voiceLog.outcome = speechLog.outcome ?? voiceLog.outcome
  }
}
