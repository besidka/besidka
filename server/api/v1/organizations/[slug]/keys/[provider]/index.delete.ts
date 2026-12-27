import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { deleteOrganizationKey } from '~~/server/utils/keys/organization-store'
import {
  logOrganizationKeyChange,
  openOrganizationKeyChange,
  readOrganizationKeyProvider,
} from '~~/server/utils/organizations/keys'

export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)
  const provider = readOrganizationKeyProvider(event)

  if (await deleteOrganizationKey(useDb(), change, provider)) {
    logOrganizationKeyChange(event, change, 'deleted', provider)
  }

  return setResponseStatus(event, 204)
})
