import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { readKeyValue } from '~~/server/utils/keys/input'
import { saveOrganizationKey } from '~~/server/utils/keys/organization-store'
import {
  changeKeyWithSkillCopies,
  logOrganizationKeyChange,
  openOrganizationKeyChange,
  readOrganizationKeyProvider,
} from '~~/server/utils/organizations/keys'

/** Adds or replaces a key. The answer never repeats it. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)
  const provider = readOrganizationKeyProvider(event)
  const value = await readKeyValue(event, provider)

  const encryptedApiKey = await useEncryptText(value)
  const leftSkillCopies = await changeKeyWithSkillCopies(
    event,
    change,
    { provider, newApiKey: value },
    () => saveOrganizationKey(useDb(), change, { provider, encryptedApiKey }),
  )

  logOrganizationKeyChange(event, change, 'saved', provider)

  return leftSkillCopies > 0
    ? { leftSkillCopies }
    : setResponseStatus(event, 204)
})
