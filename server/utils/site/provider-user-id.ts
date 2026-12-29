import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { KeyedHash } from '~~/server/utils/site/keyed-hash'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import { createKeyedHash } from '~~/server/utils/site/keyed-hash'

/**
 * The name of a person at a provider that gets a request on a key of the site
 * (BES-803). With it the provider can stop one person who misuses the key and
 * not the key itself, and an admin can find the account. It says nothing about
 * the person, and each key of the site has another one. A gateway can pass its
 * one on to several providers. Requests on the key of a person or an
 * organization never carry it.
 */

const USER_ID_HKDF_INFO = 'besidka:provider-user-id:v1'
const USER_ID_PREFIX = 'user_'

/** 160 bits. The strictest provider takes 64 characters in all. */
const USER_ID_HEX_LENGTH = 40

const USER_ID_PATTERN = new RegExp(
  `^${USER_ID_PREFIX}[0-9a-f]{${USER_ID_HEX_LENGTH}}$`,
)

type CallAdditions = Pick<
  LanguageModelV4CallOptions,
  'headers' | 'providerOptions'
>

/**
 * How each provider takes it. Google and Qwen document no field for it. The
 * site must not get the text of a chat next to the id, so two of them come
 * with a switch. xAI keeps a request for 30 days unless `store` is off
 * (`limitOpenAIInput` does the same for OpenAI). The gateway of Cloudflare
 * keeps the id in the log of the site's account, with the text unless a header
 * says no.
 */
const ADDITIONS_BY_PROVIDER: Partial<
  Record<SiteKeyProviderId, (id: string) => CallAdditions>
> = {
  'openai': id => ({ providerOptions: { openai: { safetyIdentifier: id } } }),
  'anthropic': id => ({
    providerOptions: { anthropic: { metadata: { userId: id } } },
  }),
  'xai': id => ({
    providerOptions: { xai: { safetyIdentifier: id, store: false } },
  }),
  'deepseek': id => ({ providerOptions: { deepseek: { userId: id } } }),
  'moonshotai': id => ({
    providerOptions: { moonshotai: { safetyIdentifier: id } },
  }),
  'openrouter': id => ({ providerOptions: { openrouter: { user: id } } }),
  'vercel-gateway': id => ({
    providerOptions: { gateway: { safetyIdentifier: id } },
  }),
  'cloudflare-gateway': id => ({
    headers: {
      'cf-aig-metadata': JSON.stringify({ user_id: id }),
      'cf-aig-collect-log-payload': 'false',
    },
  }),
}

async function createUserId(
  hash: KeyedHash,
  provider: string,
  userId: number,
): Promise<string> {
  const hex = await hash(provider, userId)

  return `${USER_ID_PREFIX}${hex.slice(0, USER_ID_HEX_LENGTH)}`
}

export async function withProviderUserId(
  provider: string,
  userId: number,
  params: LanguageModelV4CallOptions,
): Promise<LanguageModelV4CallOptions> {
  const createAdditions = ADDITIONS_BY_PROVIDER[provider as SiteKeyProviderId]

  if (!createAdditions) {
    return params
  }

  const id = await createUserId(
    await createKeyedHash(USER_ID_HKDF_INFO),
    provider,
    userId,
  )
  const { headers, providerOptions = {} } = createAdditions(id)
  const nextOptions = { ...params.providerOptions }

  for (const [name, options] of Object.entries(providerOptions)) {
    nextOptions[name] = { ...nextOptions[name], ...options }
  }

  return {
    ...params,
    providerOptions: nextOptions,
    ...(headers ? { headers: { ...params.headers, ...headers } } : {}),
  }
}

export function isProviderUserId(value: string): boolean {
  return USER_ID_PATTERN.test(value)
}

/**
 * The account behind an id that a provider names in a report. The id cannot be
 * read back, so this makes the ids of every account until one is the same.
 */
export async function findUserByProviderUserId(
  value: string,
  userIds: readonly number[],
): Promise<number | null> {
  const hash = await createKeyedHash(USER_ID_HKDF_INFO)

  for (const userId of userIds) {
    for (const provider of SITE_KEY_PROVIDERS) {
      if (
        ADDITIONS_BY_PROVIDER[provider]
        && await createUserId(hash, provider, userId) === value
      ) {
        return userId
      }
    }
  }

  return null
}
