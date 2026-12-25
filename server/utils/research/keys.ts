import type * as schema from '~~/server/db/schema'

/** `provider` is the value of the key row, such as `vercel-gateway`. */
export async function getDecryptedProviderKey(
  userId: number,
  provider: typeof schema.keys.$inferSelect['provider'],
): Promise<string | null> {
  const data = await useDb().query.keys.findFirst({
    where: {
      userId,
      provider,
    },
    columns: {
      apiKey: true,
    },
  })

  if (!data?.apiKey) {
    return null
  }

  return await useDecryptText(data.apiKey)
}
