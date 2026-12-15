import type { VoiceInputSettings } from '#shared/types/voice-input.d'
import {
  findTranscriptionModel,
  resolveVoiceInputSettings,
} from '#shared/utils/voice-input'
import { createError } from 'evlog'
import { providers } from '~~/providers'

type DbClient = ReturnType<typeof useDb>

export async function readVoiceInputSettings(
  db: DbClient,
  userId: number,
): Promise<VoiceInputSettings> {
  const row = await db.query.userSettings.findFirst({
    where: {
      userId,
    },
    columns: {
      voiceInput: true,
    },
  })

  return resolveVoiceInputSettings(row?.voiceInput)
}

/**
 * Merges a partial voice input settings patch into the saved value. A model
 * id must exist in the voice catalog; `null` clears the choice.
 */
export async function buildVoiceInputSettingsUpdate(
  db: DbClient,
  userId: number,
  patch: Partial<VoiceInputSettings>,
): Promise<VoiceInputSettings> {
  if (patch.model && !findTranscriptionModel(providers, patch.model)) {
    throw createError({
      message: 'Unknown voice model',
      status: 400,
      why: `"${patch.model}" is not a voice input model.`,
      fix: 'Pick a model from the Voice list in the model picker.',
    })
  }

  const current = await readVoiceInputSettings(db, userId)
  const noticeAckProviders = patch.noticeAckProviders
    ? [...new Set([
      ...current.noticeAckProviders,
      ...patch.noticeAckProviders,
    ])]
    : current.noticeAckProviders

  return {
    ...current,
    ...patch,
    noticeAckProviders,
  }
}
