import { z } from 'zod'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'
import {
  PROFILE_PHOTO_BASE64_MAX_CHARS,
  setProfilePhotoFromTool,
} from '~~/server/utils/profile-avatar/tool-input'

const inputSchema = {
  fileId: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .optional()
    .describe('file_id of a PNG, JPEG or WebP image the user owns: one '
      + 'attached to the chat, or one from list_files'),
  imageBase64: z
    .string()
    .min(1)
    .max(PROFILE_PHOTO_BASE64_MAX_CHARS)
    .optional()
    .describe('The image bytes as base64 (a data: URL prefix is allowed), '
      + `up to ${PROFILE_PHOTO_BASE64_MAX_CHARS} characters. Use it only `
      + 'when you have the actual file bytes, never to describe an image'),
}

type SetProfilePhotoInput = z.infer<z.ZodObject<typeof inputSchema>>

export const setProfilePhotoBesidkaTool = defineBesidkaTool({
  name: 'set_profile_photo',
  title: 'Set the profile photo',
  description: 'Set your Besidka profile photo from a PNG, JPEG or WebP '
    + 'image: pass fileId (an image in your library) or imageBase64 (the '
    + 'file bytes, about 360 KB at most over MCP). Exactly one of them. The '
    + 'image is saved without cropping and without its metadata (location, '
    + 'camera details), up to 5 MB, and counts toward your storage; the '
    + 'previous photo is deleted. At most 5 photo '
    + 'changes a minute and 20 an hour. Requires signing in '
    + '(settings:write).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  access: 'write',
  chat: { expose: true, tier: 'ask-every-time' },
  chatDescription: 'Set the user\'s profile photo from an image they '
    + 'attached (pass its file_id). The image is saved without cropping and '
    + 'without its metadata, and counts toward their storage. Only do this when the user '
    + 'asks for it.',
  summarize: (input: SetProfilePhotoInput) => {
    return input.fileId
      ? 'Set your profile photo from an attached image'
      : 'Set your profile photo from an uploaded image'
  },
  handler: async (input: SetProfilePhotoInput, context) => {
    const result = await setProfilePhotoFromTool({
      db: context.db,
      userId: context.userId,
      spaceId: context.spaceId,
      fileId: input.fileId,
      imageBase64: input.imageBase64,
      logger: context.logger,
    })

    context.log({
      photo_size: result.size,
      photo_source: input.fileId ? 'file' : 'base64',
    })

    return {
      updated: true,
      size: result.size,
    }
  },
})
