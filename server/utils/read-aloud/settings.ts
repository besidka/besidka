import { createError } from 'evlog'
import type {
  ReadAloudSettings,
  ReadAloudSettingsPatch,
} from '#shared/types/read-aloud.d'
import {
  DEVICE_VOICE_ID,
  findReadAloudModel,
  mergeReadAloudSettings,
  READ_ALOUD_VOICE_SET_IDS,
  resolveReadAloudSettings,
} from '#shared/utils/read-aloud'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'

type DbClient = ReturnType<typeof useDb>

export async function readReadAloudSettings(
  db: DbClient,
  userId: number,
): Promise<ReadAloudSettings> {
  const row = await db.query.userSettings.findFirst({
    where: { userId },
    columns: { readAloud: true },
  })

  return resolveReadAloudSettings(row?.readAloud)
}

function assertKnownVoices(patch: ReadAloudSettingsPatch): void {
  for (const voiceSet of READ_ALOUD_VOICE_SET_IDS) {
    const voices = READ_ALOUD_MODELS
      .filter(model => model.voiceSet === voiceSet)
      .flatMap(model => model.voices)

    const patched = Object.entries(patch.voices?.[voiceSet] ?? {})

    for (const [key, voiceId] of patched) {
      const isKnown = voices.some((voice) => {
        return voice.id === voiceId && (voice.presentation ?? 'any') === key
      })

      if (!isKnown) {
        throw createError({
          message: 'Unknown voice',
          status: 400,
          why: `"${voiceId}" is not a ${key} voice of ${voiceSet}.`,
          fix: 'Pick a voice from the list in Preferences.',
        })
      }
    }
  }
}

/**
 * Merges a partial read aloud patch into the saved value. The model must be
 * in the catalog or be the voice of the device; `null` clears the choice.
 */
export async function buildReadAloudSettingsUpdate(
  db: DbClient,
  userId: number,
  patch: ReadAloudSettingsPatch,
): Promise<ReadAloudSettings> {
  const isKnownModel = !patch.model
    || patch.model === DEVICE_VOICE_ID
    || !!findReadAloudModel(patch.model)

  if (!isKnownModel) {
    throw createError({
      message: 'Unknown read aloud model',
      status: 400,
      why: `"${patch.model}" is not a read aloud model.`,
      fix: 'Pick a model from the read aloud list in Preferences.',
    })
  }

  assertKnownVoices(patch)

  return mergeReadAloudSettings(
    await readReadAloudSettings(db, userId),
    patch,
  )
}
