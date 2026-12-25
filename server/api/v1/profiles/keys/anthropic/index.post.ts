import { createError } from 'evlog'
import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { recordFirstProviderKeyActivation } from '~~/server/utils/analytics/activation'
import {
  defineEventHandler,
  readValidatedBody,
  setResponseStatus,
} from 'nuxt/server'
import { recordKeyEvent } from '~~/server/utils/analytics/key-events'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { releaseProviderCopiesForNewKey } from '~~/server/utils/skills/provider-upload'

const RATE_LIMIT_RULE = { window: 60, max: 10 }
const RATE_LIMIT_KEY_PREFIX = 'keys-rate-limit:anthropic:post'

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, z.object({
    apiKey: z.string().nonempty(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await enforceKeysRateLimit(
    event,
    session.user.id,
    RATE_LIMIT_KEY_PREFIX,
    RATE_LIMIT_RULE,
  )

  const db = useDb()

  const existingKey = await db.query.keys.findFirst({
    where: {
      userId: parseInt(session.user.id),
      provider: 'anthropic',
    },
  })

  const apiKey = await useEncryptText(body.data.apiKey)

  if (existingKey) {
    const leftCopies = await releaseProviderCopiesForNewKey({
      db,
      userId: parseInt(session.user.id),
      newApiKey: body.data.apiKey,
      logger: useRequestLogger(event),
    })

    await db.update(schema.keys).set({
      apiKey,
    }).where(and(
      eq(schema.keys.userId, parseInt(session.user.id)),
      eq(schema.keys.provider, 'anthropic'),
    ))

    recordKeyEvent('anthropic', 'updated')

    if (leftCopies.length > 0) {
      return {
        leftSkillCopies: leftCopies.map(copy => copy.name),
      }
    }

    return setResponseStatus(event, 204, 'Key updated successfully')
  }

  await db.insert(schema.keys).values({
    userId: parseInt(session.user.id),
    provider: 'anthropic',
    apiKey,
  })

  await recordFirstProviderKeyActivation(
    parseInt(session.user.id),
    'anthropic',
  )

  recordKeyEvent('anthropic', 'created')

  return setResponseStatus(event, 201, 'Key created successfully')
})
