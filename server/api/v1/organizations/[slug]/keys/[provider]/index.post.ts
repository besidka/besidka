import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { readKeyValue } from '~~/server/utils/keys/input'
import { saveOrganizationKey } from '~~/server/utils/keys/organization-store'
import {
  logOrganizationKeyChange,
  openOrganizationKeyChange,
  readOrganizationKeyProvider,
} from '~~/server/utils/organizations/keys'

/** Adds or replaces a key. The answer never repeats it. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)
  const provider = readOrganizationKeyProvider(event)
  const value = await readKeyValue(event, provider)

  await saveOrganizationKey(useDb(), change, {
    provider,
    encryptedApiKey: await useEncryptText(value),
  })
  logOrganizationKeyChange(event, change, 'saved', provider)

  return setResponseStatus(event, 204)
})
