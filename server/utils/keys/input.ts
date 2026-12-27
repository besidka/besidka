import type { RequestEvent } from 'nuxt/server'
import { createError } from 'evlog'
import { readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { verifyMemoryJevApiKey } from '~~/server/utils/memory/jev-check'

const CLOUDFLARE_ID_MAX_LENGTH = 128
const CLOUDFLARE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/
const API_KEY_MAX_LENGTH = 2048
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTER_PATTERN = /[\x00-\x1F\x7F]/

const cloudflareIdSchema = z.string()
  .nonempty()
  .max(CLOUDFLARE_ID_MAX_LENGTH)
  .regex(CLOUDFLARE_ID_PATTERN)

const strictApiKeySchema = z.string()
  .nonempty()
  .max(API_KEY_MAX_LENGTH)
  .refine(value => !CONTROL_CHARACTER_PATTERN.test(value))

export const cloudflareGatewayKeySchema = z.object({
  accountId: cloudflareIdSchema,
  gatewayId: cloudflareIdSchema.optional(),
  apiKey: strictApiKeySchema,
})

const apiKeySchema = z.object({ apiKey: strictApiKeySchema })

/**
 * Cloudflare needs more than a key, so its row holds the encrypted JSON that
 * `getCloudflareGatewayCredentials` reads.
 */
export function serializeCloudflareGatewayKey(
  input: z.infer<typeof cloudflareGatewayKeySchema>,
): string {
  return JSON.stringify({
    accountId: input.accountId,
    gatewayId: input.gatewayId,
    apiKey: input.apiKey,
  })
}

/** TypeSafe AI is asked at once, because nothing else shows a wrong key. */
export async function assertTypesafeKeyWorks(
  event: RequestEvent,
  apiKey: string,
): Promise<void> {
  const verification = await verifyMemoryJevApiKey(apiKey)

  useRequestLogger(event).set({
    attributes: { keys: { verification } },
  })

  if (verification === 'unauthorized') {
    throw createError({
      message: 'TypeSafe AI rejected this API key',
      status: 400,
      why: 'TypeSafe AI refused the key (401 or 403) when Besidka checked '
        + 'it, so it is wrong, revoked or from another account.',
      fix: 'Copy the key again from the TypeSafe AI console '
        + '(console.typesafe.ai/keys) and paste it here.',
    })
  }
}

/** The value to encrypt from the body of a request that saves a key. */
export async function readKeyValue(
  event: RequestEvent,
  provider: string,
): Promise<string> {
  if (provider === 'cloudflare-gateway') {
    const body = await readValidatedBody(
      event,
      cloudflareGatewayKeySchema.safeParse,
    )

    if (body.error) {
      throw createInvalidKeyError()
    }

    return serializeCloudflareGatewayKey(body.data)
  }

  const body = await readValidatedBody(event, apiKeySchema.safeParse)

  if (body.error) {
    throw createInvalidKeyError()
  }

  if (provider === 'typesafe') {
    await assertTypesafeKeyWorks(event, body.data.apiKey)
  }

  return body.data.apiKey
}

/** Without the details of the check, which could repeat a part of the key. */
function createInvalidKeyError() {
  return createError({
    message: 'This does not look like an API key',
    status: 400,
    why: 'A key has no line breaks and at most '
      + `${API_KEY_MAX_LENGTH} characters.`,
    fix: 'Copy the key again and paste it here.',
  })
}
