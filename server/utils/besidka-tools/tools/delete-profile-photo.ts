import { z } from 'zod'
import { createError } from 'evlog'
import { defineBesidkaTool } from '~~/server/utils/besidka-tools/define'
import { enforceProfileAvatarRateLimit } from '~~/server/utils/profile-avatar/rate-limit'
import { deleteProfileAvatar } from '~~/server/utils/profile-avatar/store'

const inputSchema = {
  confirm: z
    .literal(true)
    .describe('Must be true. Only set it after the user asked to delete '
      + 'their profile photo'),
}

type DeleteProfilePhotoInput = z.infer<z.ZodObject<typeof inputSchema>>

export const deleteProfilePhotoBesidkaTool = defineBesidkaTool({
  name: 'delete_profile_photo',
  title: 'Delete the profile photo',
  description: 'Permanently delete your Besidka profile photo: an '
    + 'uploaded photo is deleted and frees its storage, and a Google or GitHub avatar is no '
    + 'longer shown. Signing in again does not bring it back. Counts toward '
    + 'the limit of 5 photo changes a minute and 20 an hour. Requires '
    + 'signing in (data:delete).',
  inputSchema,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  access: 'delete',
  chat: { expose: true, tier: 'ask-every-time' },
  chatDescription: 'Delete the user\'s profile photo for good. Only do this when the '
    + 'user asks for it.',
  summarize: () => {
    return 'Delete your profile photo'
  },
  handler: async (input: DeleteProfilePhotoInput, context) => {
    if (input.confirm !== true) {
      throw createError({
        status: 400,
        message: 'Set confirm to true to delete the profile photo.',
      })
    }

    await enforceProfileAvatarRateLimit(context.userId)
    await deleteProfileAvatar(context.userId, context.logger)

    context.log({ deleted: true })

    return { deleted: true }
  },
})
