import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { isDefaultModelTask } from '#shared/utils/default-models'
import { adminDefaultModelSchema } from '#shared/utils/features/admin-schemas'
import { setDefaultModel } from '~~/server/utils/admin/default-models'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const { task } = getDecodedRouterParams(event)

  if (!isDefaultModelTask(task)) {
    throw createError({
      message: 'Task not found',
      status: 404,
      why: 'unknown_task',
    })
  }

  const body = await readValidatedBody(event, adminDefaultModelSchema.safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  return await setDefaultModel(context, task, body.data.modelId)
})
