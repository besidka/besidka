import { z } from 'zod'
import { getLegalNoticeById } from '#shared/utils/legal-notices'
import { BACKGROUND_COST_LIMITS_USD } from '#shared/utils/background-tasks'
import {
  COLOR_THEME_ACCENTS,
  COLOR_THEME_NEUTRALS,
} from '#shared/utils/color-themes'
import { reasoningLevels } from '#shared/utils/reasoning'
import {
  RESEARCH_PRESETS,
  RESEARCH_SEARCH_PROVIDERS,
} from '#shared/utils/research-custom'
import {
  IMAGE_UPLOAD_FORMATS,
  IMAGE_UPLOAD_MAX_WIDTHS,
  IMAGE_UPLOAD_QUALITY_MAX,
  IMAGE_UPLOAD_QUALITY_MIN,
} from '#shared/utils/image-upload-format'

export const FAVORITE_MODELS_MAX_COUNT = 50
export const FAVORITE_MODEL_ID_MAX_CHARS = 100

export const favoriteModelIdsSchema = z
  .array(z.string().max(FAVORITE_MODEL_ID_MAX_CHARS))
  .max(FAVORITE_MODELS_MAX_COUNT)

export const favoriteGatewayModelsSchema = z.object({
  vercel: favoriteModelIdsSchema.optional(),
  cloudflare: favoriteModelIdsSchema.optional(),
  openrouter: favoriteModelIdsSchema.optional(),
})

export const defaultReasoningLevelSchema = z.enum(reasoningLevels).nullable()

export const imageUploadFormatSchema = z.enum(IMAGE_UPLOAD_FORMATS).nullable()

export const imageUploadMaxWidthSchema = z
  .literal(IMAGE_UPLOAD_MAX_WIDTHS)
  .nullable()

export const imageUploadQualitySchema = z.number()
  .int()
  .min(IMAGE_UPLOAD_QUALITY_MIN)
  .max(IMAGE_UPLOAD_QUALITY_MAX)
  .nullable()

export const researchSettingsSchema = z.object({
  preset: z.enum(RESEARCH_PRESETS),
  searchProvider: z.enum(RESEARCH_SEARCH_PROVIDERS).nullable(),
})

export const backgroundTaskSettingsSchema = z.object({
  costLimitUsd: z.literal(BACKGROUND_COST_LIMITS_USD),
})

export const colorThemeSchema = z.object({
  accent: z.enum(COLOR_THEME_ACCENTS),
  neutral: z.enum(COLOR_THEME_NEUTRALS),
})

export const dismissOfferIdsSchema = z
  .array(z.number().int().positive())
  .min(1)
  .max(20)

export const LEGAL_NOTICE_ID_MAX_CHARS = 100
export const LEGAL_NOTICE_IDS_MAX_COUNT = 20

export const dismissLegalNoticeIdsSchema = z
  .array(z.string().max(LEGAL_NOTICE_ID_MAX_CHARS))
  .min(1)
  .max(LEGAL_NOTICE_IDS_MAX_COUNT)
  .refine((noticeIds) => {
    return noticeIds.every((noticeId) => {
      return getLegalNoticeById(noticeId) !== null
    })
  }, { message: 'Unknown legal notice id' })
