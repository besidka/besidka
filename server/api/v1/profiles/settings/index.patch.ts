import { createError } from 'evlog'
import type { GatewayId } from '#shared/types/gateways.d'
import { COLOR_THEMES_FEATURE_KEY } from '#shared/utils/color-themes'
import { jevRoleSettingsPatchSchema } from '#shared/utils/jev-schemas'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import {
  defaultReasoningLevelSchema,
  dismissLegalNoticeIdsSchema,
  dismissOfferIdsSchema,
  imageUploadFormatSchema,
  imageUploadMaxWidthSchema,
  imageUploadQualitySchema,
  favoriteGatewayModelsSchema,
  favoriteModelIdsSchema,
  backgroundTaskSettingsSchema,
  colorThemeSchema,
  researchSettingsSchema,
} from '#shared/utils/user-settings-schemas'
import { readAloudSettingsPatchSchema } from '#shared/utils/read-aloud'
import { voiceChatSettingsPatchSchema } from '#shared/utils/voice-chat'
import { voiceInputSettingsPatchSchema } from '#shared/utils/voice-input'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  memorySettingsPatchShape,
  refineMemorySettingsPatch,
} from '#shared/utils/memory-schemas'
import {
  mergeDismissedLegalNoticeIds,
  readDismissedLegalNoticeIds,
} from '~~/server/utils/legal/notice-dismissal'
import { requireFeature } from '~~/server/utils/features/guards'
import { enforceGatewayModelsRateLimit } from '~~/server/utils/gateways/catalog-rate-limit'
import { assertMemoryModelChoice } from '~~/server/utils/memory/validate-model-choice'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { buildReadAloudSettingsUpdate } from '~~/server/utils/read-aloud/settings'
import { addDismissedOfferIds } from '~~/server/utils/site/dismissed-offers'
import { buildVoiceChatSettingsUpdate } from '~~/server/utils/voice-chat/settings'
import { buildVoiceInputSettingsUpdate } from '~~/server/utils/voice-input/settings'
import {
  applyUserSettingsUpdate,
  dedupeFavoriteGatewayModels,
  toPublicSettingsFields,
} from '~~/server/utils/settings/apply-user-settings'
import type {
  UserSettingsFieldUpdates,
} from '~~/server/utils/settings/apply-user-settings'

const memoryModelScopes = [
  {
    modelKey: 'profileMemoryModel',
    gatewayKey: 'profileMemoryGateway',
  },
  {
    modelKey: 'projectMemoryModel',
    gatewayKey: 'projectMemoryGateway',
  },
] as const

interface MemoryModelChoiceToValidate {
  model: string
  gateway: GatewayId | null
}

export default defineEventHandler(async (event) => {
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const body = await readValidatedBody(event, z.object({
    reasoningExpanded: z.boolean().optional(),
    reasoningAutoHide: z.boolean().optional(),
    defaultReasoningLevel: defaultReasoningLevelSchema.optional(),
    imageUploadFormat: imageUploadFormatSchema.optional(),
    imageUploadMaxWidth: imageUploadMaxWidthSchema.optional(),
    imageUploadQuality: imageUploadQualitySchema.optional(),
    allowExternalLinks: z.boolean().nullable().optional(),
    notificationPromptState: z.boolean().nullable().optional(),
    sidebarPinned: z.boolean().optional(),
    favoriteModels: favoriteModelIdsSchema.optional(),
    favoriteGatewayModels: favoriteGatewayModelsSchema.optional(),
    typesafeRoles: jevRoleSettingsPatchSchema.nullable().optional(),
    dismissLegalNoticeIds: dismissLegalNoticeIdsSchema.optional(),
    dismissOfferIds: dismissOfferIdsSchema.optional(),
    voiceInput: voiceInputSettingsPatchSchema.optional(),
    voiceChat: voiceChatSettingsPatchSchema.optional(),
    readAloud: readAloudSettingsPatchSchema.optional(),
    research: researchSettingsSchema.optional(),
    backgroundTasks: backgroundTaskSettingsSchema.optional(),
    colorTheme: colorThemeSchema.nullable().optional(),
    ...memorySettingsPatchShape,
  }).superRefine(refineMemorySettingsPatch).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const db = useDb()
  const userId = parseInt(session.user.id)
  const logger = useRequestLogger(event)

  const fieldUpdates: UserSettingsFieldUpdates = {}

  if (body.data.reasoningExpanded !== undefined) {
    fieldUpdates.stepsExpanded = body.data.reasoningExpanded
  }

  if (body.data.reasoningAutoHide !== undefined) {
    fieldUpdates.stepsAutoHide = body.data.reasoningAutoHide
  }

  if ('defaultReasoningLevel' in body.data) {
    fieldUpdates.defaultReasoningLevel
      = body.data.defaultReasoningLevel ?? null
  }

  if ('imageUploadFormat' in body.data) {
    fieldUpdates.imageUploadFormat = body.data.imageUploadFormat ?? null
  }

  if ('imageUploadMaxWidth' in body.data) {
    fieldUpdates.imageUploadMaxWidth = body.data.imageUploadMaxWidth ?? null
  }

  if ('imageUploadQuality' in body.data) {
    fieldUpdates.imageUploadQuality = body.data.imageUploadQuality ?? null
  }

  if ('allowExternalLinks' in body.data) {
    fieldUpdates.allowExternalLinks = body.data.allowExternalLinks ?? null
  }

  if ('notificationPromptState' in body.data) {
    fieldUpdates.notificationPromptState
      = body.data.notificationPromptState ?? null
  }

  if (body.data.sidebarPinned !== undefined) {
    fieldUpdates.sidebarPinned = body.data.sidebarPinned
  }

  if (body.data.favoriteModels !== undefined) {
    fieldUpdates.favoriteModels = [...new Set(body.data.favoriteModels)]
  }

  if (body.data.favoriteGatewayModels !== undefined) {
    fieldUpdates.favoriteGatewayModels = dedupeFavoriteGatewayModels(
      body.data.favoriteGatewayModels,
    )
  }

  if (body.data.memoryEnabled !== undefined) {
    fieldUpdates.memoryEnabled = body.data.memoryEnabled
  }

  if (body.data.memoryExtractionEnabled !== undefined) {
    fieldUpdates.memoryExtractionEnabled = body.data.memoryExtractionEnabled
  }

  if (body.data.chatSearchEnabled !== undefined) {
    fieldUpdates.chatSearchEnabled = body.data.chatSearchEnabled
  }

  if (body.data.aboutMe === null) {
    fieldUpdates.aboutMe = null
  }

  if (body.data.typesafeRoles !== undefined) {
    fieldUpdates.typesafeRoles = body.data.typesafeRoles
  }

  if (body.data.dismissLegalNoticeIds !== undefined) {
    fieldUpdates.dismissedLegalNoticeIds = mergeDismissedLegalNoticeIds(
      await readDismissedLegalNoticeIds(db, userId),
      body.data.dismissLegalNoticeIds,
    )
  }

  if (body.data.dismissOfferIds !== undefined) {
    await requireFeature(event, FREE_ACCESS_FEATURE_KEY, null)
    fieldUpdates.dismissedOfferIds = await addDismissedOfferIds(
      db,
      userId,
      body.data.dismissOfferIds,
    )
  }

  if (body.data.voiceInput !== undefined) {
    fieldUpdates.voiceInput = await buildVoiceInputSettingsUpdate(
      db,
      userId,
      body.data.voiceInput,
    )
  }

  if (body.data.voiceChat !== undefined) {
    fieldUpdates.voiceChat = await buildVoiceChatSettingsUpdate(
      db,
      userId,
      body.data.voiceChat,
    )
  }

  if (body.data.readAloud !== undefined) {
    fieldUpdates.readAloud = await buildReadAloudSettingsUpdate(
      db,
      userId,
      body.data.readAloud,
    )
  }

  if (body.data.research !== undefined) {
    fieldUpdates.research = body.data.research
  }

  if (body.data.backgroundTasks !== undefined) {
    fieldUpdates.backgroundTasks = body.data.backgroundTasks
  }

  if (body.data.colorTheme !== undefined) {
    await requireFeature(event, COLOR_THEMES_FEATURE_KEY, null)
    fieldUpdates.colorTheme = body.data.colorTheme
  }

  const memoryModelChoices: MemoryModelChoiceToValidate[] = []

  for (const { modelKey, gatewayKey } of memoryModelScopes) {
    const model = body.data[modelKey]
    const gateway = body.data[gatewayKey]

    if (gateway !== undefined && model === undefined) {
      throw createError({
        message: 'Invalid request body',
        status: 400,
        why: `${gatewayKey} was sent without ${modelKey}.`,
        fix: `Send ${modelKey} together with its gateway.`,
      })
    }

    if (model === undefined) {
      continue
    }

    fieldUpdates[modelKey] = model
    fieldUpdates[gatewayKey] = model === null ? null : (gateway ?? null)

    if (model !== null) {
      memoryModelChoices.push({
        model,
        gateway: gateway ?? null,
      })
    }
  }

  if (Object.keys(fieldUpdates).length === 0) {
    throw createError({
      message: 'No fields to update',
      status: 400,
    })
  }

  for (const { model, gateway } of memoryModelChoices) {
    if (gateway !== null) {
      await enforceGatewayModelsRateLimit(event, session.user.id)
    }

    await assertMemoryModelChoice({ userId, model, gateway, logger })
  }

  await applyUserSettingsUpdate({ db, userId, fieldUpdates })

  return toPublicSettingsFields(fieldUpdates)
})
