import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { deleteOrganizationKey } from '~~/server/utils/keys/organization-store'
import {
  changeKeyWithSkillCopies,
  logOrganizationKeyChange,
  openOrganizationKeyChange,
  readOrganizationKeyProvider,
} from '~~/server/utils/organizations/keys'

export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)
  const provider = readOrganizationKeyProvider(event)
  let isDeleted = false
  const leftSkillCopies = await changeKeyWithSkillCopies(
    event,
    change,
    { provider, newApiKey: null },
    async () => {
      isDeleted = await deleteOrganizationKey(useDb(), change, provider)
    },
  )

  if (isDeleted) {
    logOrganizationKeyChange(event, change, 'deleted', provider)
  }

  return leftSkillCopies > 0
    ? { leftSkillCopies }
    : setResponseStatus(event, 204)
})
