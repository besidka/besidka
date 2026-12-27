import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { nameProjectOwner } from '~~/server/utils/projects/ownerless'
import {
  openOwnerlessProjectChange,
} from '~~/server/utils/projects/ownerless-request'

const bodySchema = z.object({
  userId: z.string().regex(/^[1-9]\d{0,14}$/),
})

/** Names the next owner of a project whose owner left. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Choose the next owner of the project',
      status: 400,
      why: body.error.message,
    })
  }

  const { organization, projectId } = await openOwnerlessProjectChange(
    event,
    'project-owner-name',
  )

  await nameProjectOwner(
    useDb(),
    organization.id,
    projectId,
    Number(body.data.userId),
  )

  return { success: true }
})
