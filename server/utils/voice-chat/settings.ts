import type {
  VoiceChatSettings,
  VoiceChatSettingsPatch,
} from '#shared/types/voice-chat.d'
import {
  findVoiceChatModel,
  listVoiceChatVoices,
  mergeVoiceChatSettings,
  resolveVoiceChatSettings,
  VOICE_CHAT_PRESENTATIONS,
  VOICE_CHAT_PROVIDER_IDS,
} from '#shared/utils/voice-chat'
import { isChainedVoiceChatId } from '#shared/utils/voice-chat-chained'
import { createError } from 'evlog'

type DbClient = ReturnType<typeof useDb>

export async function readVoiceChatSettings(
  db: DbClient,
  userId: number,
): Promise<VoiceChatSettings> {
  const row = await db.query.userSettings.findFirst({
    where: {
      userId,
    },
    columns: {
      voiceChat: true,
    },
  })

  return resolveVoiceChatSettings(row?.voiceChat)
}

function assertKnownVoices(patch: VoiceChatSettingsPatch): void {
  for (const provider of VOICE_CHAT_PROVIDER_IDS) {
    for (const presentation of VOICE_CHAT_PRESENTATIONS) {
      const voiceId = patch.voices?.[provider]?.[presentation]

      if (!voiceId) {
        continue
      }

      const isKnown = listVoiceChatVoices(provider, presentation)
        .some(voice => voice.id === voiceId)

      if (!isKnown) {
        throw createError({
          message: 'Unknown voice',
          status: 400,
          why: `"${voiceId}" is not a ${presentation} voice of ${provider}.`,
          fix: 'Pick a voice from the list in Preferences.',
        })
      }
    }
  }
}

/**
 * Merges a partial voice chat settings patch into the saved value. The model
 * must exist in the voice chat catalog, or be the choice of dictation and read
 * aloud (BES-704), and each voice must belong to the presentation it is saved
 * under; `null` clears the model choice.
 */
export async function buildVoiceChatSettingsUpdate(
  db: DbClient,
  userId: number,
  patch: VoiceChatSettingsPatch,
): Promise<VoiceChatSettings> {
  const isKnownModel = !patch.model
    || isChainedVoiceChatId(patch.model)
    || findVoiceChatModel(patch.model)

  if (!isKnownModel) {
    throw createError({
      message: 'Unknown voice chat model',
      status: 400,
      why: `"${patch.model}" is not a voice chat model.`,
      fix: 'Pick a model from the voice chat list in Preferences.',
    })
  }

  assertKnownVoices(patch)

  return mergeVoiceChatSettings(
    await readVoiceChatSettings(db, userId),
    patch,
  )
}
