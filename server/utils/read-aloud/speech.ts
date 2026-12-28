import { APICallError } from '@ai-sdk/provider'
import { createError } from 'evlog'
import type {
  ReadAloudModel,
  ReadAloudSettings,
  ReadAloudUsage,
} from '#shared/types/read-aloud.d'
import type { GoogleDataRecipient } from '#shared/utils/google-data-recipient'
import {
  computeReadAloudCost,
  findReadAloudModel,
  getReadAloudRecipientId,
  isReadAloudGateway,
  READ_ALOUD_USAGE_HEADER,
  resolveReadAloudModel,
  resolveReadAloudVoice,
} from '#shared/utils/read-aloud'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { assertProviderTransferConsent } from '~~/server/utils/legal/consent'
import type { SpeechAudio } from '~~/server/utils/read-aloud/audio'
import { measureSpeechSeconds } from '~~/server/utils/read-aloud/audio'
import {
  createReadAloudProviderError,
} from '~~/server/utils/read-aloud/errors'
import { readReadAloudSettings } from '~~/server/utils/read-aloud/settings'
import type { SpeechCredentials } from '~~/server/utils/read-aloud/synthesize'
import {
  READ_ALOUD_TIMEOUT_MS,
  readSpeechCredentials,
  synthesizeSpeech,
} from '~~/server/utils/read-aloud/synthesize'
import {
  readErrorCode,
  readProviderReason,
  unwrapGatewayError,
} from '~~/server/utils/voice-input/provider-errors'
import { loadDefaultModels } from '~~/server/utils/site/default-models'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { listKeyProviders } from '~~/server/utils/keys/resolver'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  createMissingKeyError,
  readKeyOwnerType,
} from '~~/server/utils/keys/owner-copy'

type DbClient = ReturnType<typeof useDb>

type LegalConsent = Parameters<typeof assertProviderTransferConsent>[0]

export interface SpeechAccess {
  scope: KeyScope
  model: ReadAloudModel
  settings: ReadAloudSettings
  credentials: SpeechCredentials
}

/** The provider whose data transfer needs its own consent, if any. */
export function getReadAloudTransferProviderId(
  model: ReadAloudModel,
): string | null {
  return model.route === 'deepseek' || model.route === 'qwen'
    ? model.route
    : null
}

/** Who gets the text, for the Google data guard. */
export function getReadAloudRecipient(
  model: ReadAloudModel,
): GoogleDataRecipient {
  return {
    providerId: model.route,
    gatewayId: isReadAloudGateway(model.route) ? model.route : null,
    modelId: model.apiId,
  }
}

/**
 * With nothing saved, the model that the page shows is the right one: the
 * default of the site can change while the page is open (BES-797).
 */
async function readSpeechModel(
  db: DbClient,
  scope: KeyScope,
  shownModelId?: string,
): Promise<{ settings: ReadAloudSettings, model: ReadAloudModel | null }> {
  const settings = await readReadAloudSettings(db, scope.userId)
  const keyProviders = await listKeyProviders({ db, scope })
  const defaultModelId = shownModelId
    ?? (await loadDefaultModels())['read-aloud']

  return {
    settings,
    model: resolveReadAloudModel(settings.model, (keyProviderId) => {
      return keyProviders.has(keyProviderId)
    }, defaultModelId),
  }
}

/** Who gets the texts of the user now. Null when the device reads them. */
export async function readReadAloudRecipient(
  db: DbClient,
  scope: KeyScope,
  shownModelId?: string,
): Promise<GoogleDataRecipient | null> {
  const { model } = await readSpeechModel(db, scope, shownModelId)

  return model ? getReadAloudRecipient(model) : null
}

/**
 * True when no text leaves the device: the user picked its voice, or has no
 * key with a voice. A picked model that lost its key is not that.
 */
export async function isDeviceVoiceUsed(
  db: DbClient,
  scope: KeyScope,
  shownModelId?: string,
): Promise<boolean> {
  const { settings, model } = await readSpeechModel(db, scope, shownModelId)

  return !model && !findReadAloudModel(settings.model ?? '')
}

/**
 * Everything that must be true before a text goes to the voice the user
 * picked: the page and the server mean the same model, its key is saved, the
 * notice about its provider is accepted and the transfer consent exists.
 */
export async function openSpeechAccess(input: {
  db: DbClient
  scope: KeyScope
  /** The model that the page expects, when it names one. */
  modelId?: string
  legalConsent: LegalConsent
  speechLog: Record<string, unknown>
}): Promise<SpeechAccess> {
  const { db, scope, speechLog } = input
  const { settings, model } = await readSpeechModel(
    db,
    scope,
    input.modelId,
  )
  const isOtherModel = model && input.modelId && model.id !== input.modelId

  if (isOtherModel) {
    speechLog.outcome = 'model-changed'

    throw createError({
      message: 'Your read aloud model has changed',
      status: 409,
      code: 'read-aloud-model-changed',
      why: 'It was changed in another tab or on another device.',
      fix: 'Reload the page, then try again.',
    })
  }

  const credentials = model ? await readSpeechCredentials(scope, model) : null

  if (!model || !credentials) {
    speechLog.outcome = 'no-key'

    throw createMissingKeyError(scope, { feature: 'This voice' }, {
      message: 'This voice needs a provider key',
      status: 422,
      code: 'read-aloud-no-key',
      why: 'No key for the picked read aloud model is saved.',
      fix: 'Add the key in Profile, API keys, or pick another read aloud '
        + 'model in Preferences.',
    })
  }

  speechLog.route = model.route
  speechLog.model = model.id

  if (!settings.noticeAckRecipients.includes(getReadAloudRecipientId(model))) {
    speechLog.outcome = 'notice-required'

    throw createError({
      message: 'Accept the read aloud notice first',
      status: 409,
      code: 'read-aloud-notice-required',
      why: 'The text of the reply goes to the voice provider.',
      fix: 'Read the notice and press Continue.',
    })
  }

  assertProviderTransferConsent(
    input.legalConsent,
    getReadAloudTransferProviderId(model),
  )

  return { scope, model, settings, credentials }
}

/** Makes the sound of one text. The log gets counts, never the text. */
export async function createSpeech(
  access: SpeechAccess,
  text: string,
  speechLog: Record<string, unknown>,
): Promise<{ audio: SpeechAudio, usage: ReadAloudUsage }> {
  const { model, settings, credentials } = access
  const startedAt = Date.now()
  let audio: SpeechAudio

  try {
    audio = await synthesizeSpeech(credentials, {
      model,
      voice: resolveReadAloudVoice(model, settings),
      text,
      abortSignal: AbortSignal.timeout(READ_ALOUD_TIMEOUT_MS),
    })
  } catch (exception) {
    const failure = unwrapGatewayError(exception)

    speechLog.outcome = 'error'
    speechLog.providerLatencyMs = Date.now() - startedAt
    speechLog.errorCode = readErrorCode(failure)
    speechLog.providerReason = readProviderReason(failure)

    if (!APICallError.isInstance(failure)) {
      speechLog.exception = exceptionSummary(failure)
    }

    await recordKeyError({
      scope: access.scope,
      provider: getReadAloudKeyProviderId(model.route),
      model: model.id,
    }, failure)

    throw createReadAloudProviderError(
      failure,
      model.providerName,
      await readKeyOwnerType(
        access.scope,
        getReadAloudKeyProviderId(model.route),
      ),
    )
  }

  const seconds = Math.round(measureSpeechSeconds(audio) * 10) / 10
  const usage = {
    model: model.id,
    route: model.route,
    characters: text.length,
    seconds,
    requests: 1,
    cost: computeReadAloudCost(model, text, seconds),
  }

  Object.assign(speechLog, {
    outcome: 'ok',
    providerLatencyMs: Date.now() - startedAt,
    characters: usage.characters,
    seconds,
    audioBytes: audio.bytes.length,
    cost: usage.cost,
  })

  await recordKeyUsage({
    scope: access.scope,
    provider: getReadAloudKeyProviderId(model.route),
    model: model.id,
    cost: usage.cost,
  })

  return { audio, usage }
}

export function createSpeechResponse(
  audio: SpeechAudio,
  usage: ReadAloudUsage,
  headers: Record<string, string> = {},
): Response {
  return new Response(audio.bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      'Content-Type': audio.mediaType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      [READ_ALOUD_USAGE_HEADER]: JSON.stringify(usage),
      ...headers,
    },
  })
}
