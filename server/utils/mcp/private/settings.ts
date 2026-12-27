import { createError } from 'evlog'
import { z } from 'zod'
import { MEMORY_SETTING_DEFAULTS } from '#shared/utils/memory-policy'
import { parseReasoningLevel } from '#shared/utils/reasoning'
import {
  parseImageUploadFormat,
  parseImageUploadMaxWidth,
  parseImageUploadQuality,
} from '#shared/utils/image-upload-format'
import {
  defaultReasoningLevelSchema,
  favoriteGatewayModelsSchema,
  favoriteModelIdsSchema,
  imageUploadFormatSchema,
  imageUploadMaxWidthSchema,
  imageUploadQualitySchema,
} from '#shared/utils/user-settings-schemas'
import {
  getEffectiveUserFilePolicy,
  getGlobalMonthlyTransformStats,
} from '~~/server/utils/files/file-governance'
import { getUserStorageBreakdown } from '~~/server/utils/storage/usage'
import {
  listTranscriptionModels,
  resolveVoiceInputSettings,
  voiceInputSettingsPatchSchema,
} from '#shared/utils/voice-input'
import { providers } from '~~/providers'
import {
  buildVoiceInputSettingsUpdate,
} from '~~/server/utils/voice-input/settings'
import {
  applyUserSettingsUpdate,
  dedupeFavoriteGatewayModels,
  toPublicSettingsFields,
} from '~~/server/utils/settings/apply-user-settings'
import type {
  UserSettingsFieldUpdates,
} from '~~/server/utils/settings/apply-user-settings'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export const mcpSettingsPatchShape = {
  reasoningExpanded: z.boolean().optional(),
  reasoningAutoHide: z.boolean().optional(),
  defaultReasoningLevel: defaultReasoningLevelSchema.optional(),
  imageUploadFormat: imageUploadFormatSchema.optional(),
  imageUploadMaxWidth: imageUploadMaxWidthSchema.optional(),
  imageUploadQuality: imageUploadQualitySchema.optional(),
  favoriteModels: favoriteModelIdsSchema.optional(),
  favoriteGatewayModels: favoriteGatewayModelsSchema.strict().optional(),
  sidebarPinned: z.boolean().optional(),
  memoryEnabled: z.boolean().optional(),
  chatSearchEnabled: z.boolean().optional(),
  voiceInput: voiceInputSettingsPatchSchema
    .omit({ noticeAckProviders: true, silenceNoticeSeen: true })
    .optional(),
}

const mcpSettingsPatchSchema = z.object(mcpSettingsPatchShape).strict()

export type McpSettingsPatch = z.infer<typeof mcpSettingsPatchSchema>

export async function getMcpSettings(db: DbClient, userId: number) {
  const settings = await db.query.userSettings.findFirst({
    where: {
      userId,
    },
    columns: {
      stepsExpanded: true,
      stepsAutoHide: true,
      defaultReasoningLevel: true,
      imageUploadFormat: true,
      imageUploadMaxWidth: true,
      imageUploadQuality: true,
      sidebarPinned: true,
      favoriteModels: true,
      favoriteGatewayModels: true,
      memoryEnabled: true,
      memoryExtractionEnabled: true,
      chatSearchEnabled: true,
      profileMemoryModel: true,
      projectMemoryModel: true,
      voiceInput: true,
    },
  })
  const voiceInput = resolveVoiceInputSettings(settings?.voiceInput)

  return {
    reasoningExpanded: settings?.stepsExpanded ?? false,
    reasoningAutoHide: settings?.stepsAutoHide ?? true,
    defaultReasoningLevel: parseReasoningLevel(
      settings?.defaultReasoningLevel,
    ),
    imageUploadFormat: parseImageUploadFormat(settings?.imageUploadFormat),
    imageUploadMaxWidth: parseImageUploadMaxWidth(
      settings?.imageUploadMaxWidth,
    ),
    imageUploadQuality: parseImageUploadQuality(
      settings?.imageUploadQuality,
    ),
    favoriteModels: settings?.favoriteModels ?? [],
    favoriteGatewayModels: settings?.favoriteGatewayModels ?? {},
    sidebarPinned: settings?.sidebarPinned ?? false,
    memoryEnabled: settings?.memoryEnabled
      ?? MEMORY_SETTING_DEFAULTS.memoryEnabled,
    chatSearchEnabled: settings?.chatSearchEnabled
      ?? MEMORY_SETTING_DEFAULTS.chatSearchEnabled,
    memoryExtractionEnabled: settings?.memoryExtractionEnabled
      ?? MEMORY_SETTING_DEFAULTS.memoryExtractionEnabled,
    profileMemoryModel: settings?.profileMemoryModel ?? null,
    projectMemoryModel: settings?.projectMemoryModel ?? null,
    voiceInput: {
      model: voiceInput.model,
      language: voiceInput.language,
      holdSpace: voiceInput.holdSpace,
      models: listTranscriptionModels(providers).map((entry) => {
        return {
          id: entry.id,
          provider: entry.route,
          name: entry.model.name,
          status: entry.model.status ?? 'active',
        }
      }),
    },
  }
}

/**
 * The one storage allowance and what fills it, in the same categories as the
 * Storage page, plus the plan and limits the Storage page shows. Read-only:
 * space is freed with the existing delete tools, and limits are set by the
 * admin.
 */
export async function getMcpStorage(db: DbClient, userId: number) {
  const [policy, breakdown, globalTransforms] = await Promise.all([
    getEffectiveUserFilePolicy(userId, db),
    getUserStorageBreakdown(userId, db),
    getGlobalMonthlyTransformStats(db),
  ])

  return {
    usedBytes: breakdown.totalBytes,
    totalBytes: policy.maxStorageBytes,
    categories: breakdown.categories,
    plan: {
      tier: policy.tier,
      maxFilesPerMessage: policy.maxFilesPerMessage,
      maxMessageFilesBytes: policy.maxMessageFilesBytes,
      fileRetentionDays: policy.fileRetentionDays,
      imageTransformLimitTotal: policy.imageTransformLimitTotal,
      imageTransformUsedTotal: policy.imageTransformUsedTotal,
      sharedTransformsLeftThisMonth: globalTransforms.remaining,
    },
  }
}

function buildFieldUpdates(patch: McpSettingsPatch): UserSettingsFieldUpdates {
  const fieldUpdates: UserSettingsFieldUpdates = {}

  if (patch.reasoningExpanded !== undefined) {
    fieldUpdates.stepsExpanded = patch.reasoningExpanded
  }

  if (patch.reasoningAutoHide !== undefined) {
    fieldUpdates.stepsAutoHide = patch.reasoningAutoHide
  }

  if (patch.defaultReasoningLevel !== undefined) {
    fieldUpdates.defaultReasoningLevel = patch.defaultReasoningLevel
  }

  if (patch.imageUploadFormat !== undefined) {
    fieldUpdates.imageUploadFormat = patch.imageUploadFormat
  }

  if (patch.imageUploadMaxWidth !== undefined) {
    fieldUpdates.imageUploadMaxWidth = patch.imageUploadMaxWidth
  }

  if (patch.imageUploadQuality !== undefined) {
    fieldUpdates.imageUploadQuality = patch.imageUploadQuality
  }

  if (patch.favoriteModels !== undefined) {
    fieldUpdates.favoriteModels = [...new Set(patch.favoriteModels)]
  }

  if (patch.favoriteGatewayModels !== undefined) {
    fieldUpdates.favoriteGatewayModels = dedupeFavoriteGatewayModels(
      patch.favoriteGatewayModels,
    )
  }

  if (patch.sidebarPinned !== undefined) {
    fieldUpdates.sidebarPinned = patch.sidebarPinned
  }

  if (patch.memoryEnabled !== undefined) {
    fieldUpdates.memoryEnabled = patch.memoryEnabled
  }

  if (patch.chatSearchEnabled !== undefined) {
    fieldUpdates.chatSearchEnabled = patch.chatSearchEnabled
  }

  return fieldUpdates
}

async function assertMemoryEnableDoesNotResumeExtraction(
  db: DbClient,
  userId: number,
): Promise<void> {
  const current = await getMcpSettings(db, userId)

  if (current.memoryEnabled) {
    return
  }

  if (!current.memoryExtractionEnabled) {
    const projectWithAutoUpdateOn = await db.query.projects.findFirst({
      where: { userId, memoryAutoUpdate: 'on', RAW: isInReachableSpace },
      columns: { id: true },
    })

    if (!projectWithAutoUpdateOn) {
      return
    }
  }

  throw createError({
    status: 400,
    message: 'Turning memory on would also resume automatic memory '
      + 'updates from your chats, which use your API keys. Turn memory on '
      + 'in Besidka (Profile, Memory) instead.',
  })
}

/**
 * Updates the display and chat preferences a connected app may change.
 * Settings that authorize spend or change who receives data (automatic
 * memory extraction, the memory models and gateways, the TypeSafe AI roles,
 * the "about me" text, consents) are not in the schema, and a strict
 * schema refuses any key it does not list. Writes go through the same
 * `applyUserSettingsUpdate` as the web settings route.
 */
export async function updateMcpSettings(
  db: DbClient,
  userId: number,
  input: unknown,
) {
  const parsed = mcpSettingsPatchSchema.safeParse(input)

  if (!parsed.success) {
    throw createError({
      status: 400,
      message: 'Invalid settings: '
        + `${parsed.error.issues[0]?.message ?? 'check the fields'}`,
      why: parsed.error.message,
    })
  }

  const fieldUpdates = buildFieldUpdates(parsed.data)

  if (parsed.data.voiceInput && Object.keys(parsed.data.voiceInput).length) {
    fieldUpdates.voiceInput = await buildVoiceInputSettingsUpdate(
      db,
      userId,
      parsed.data.voiceInput,
    )
  }

  if (Object.keys(fieldUpdates).length === 0) {
    throw createError({
      status: 400,
      message: 'Send at least one setting to change.',
    })
  }

  if (fieldUpdates.memoryEnabled === true) {
    await assertMemoryEnableDoesNotResumeExtraction(db, userId)
  }

  await applyUserSettingsUpdate({ db, userId, fieldUpdates })

  const { voiceInput, ...publicFields } = toPublicSettingsFields(fieldUpdates)

  return {
    ...publicFields,
    ...(voiceInput
      ? {
        voiceInput: {
          model: voiceInput.model,
          language: voiceInput.language,
          holdSpace: voiceInput.holdSpace,
        },
      }
      : {}),
  }
}
