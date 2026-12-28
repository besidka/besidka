import type { OrganizationConnectorNotice } from '#shared/types/organization-connectors.d'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import OrganizationNote from '../../../../../app/components/Profile/Connectors/OrganizationNote.vue'

const LISTED = [{ title: 'Notes', host: 'mcp.notes.example' }]

async function mountText(notice: Partial<OrganizationConnectorNotice>) {
  const wrapper = await mountSuspended(OrganizationNote, {
    props: {
      notice: {
        organizationName: 'Acme',
        rule: 'listed',
        listed: [],
        refusals: {},
        ...notice,
      },
    },
  })

  return wrapper.text()
}

enableAutoUnmount(afterEach)

describe('note about the connectors of an organization', () => {
  it('says that each connector on the list needs a sign-in', async () => {
    const text = await mountText({ listed: LISTED })

    expect(text).toContain('In Acme only its connectors work')
    expect(text).toContain('Sign in to each with your own account')
  })

  it('says when no connector works', async () => {
    expect(await mountText({}))
      .toContain('Acme has no connector on its list that you can use')
  })

  it('says that the rest works in an open organization', async () => {
    const text = await mountText({ rule: 'open', listed: LISTED })

    expect(text).toContain('you can use your connectors, except the ones')
    expect(text).not.toContain('mcp.notes.example')
  })
})
