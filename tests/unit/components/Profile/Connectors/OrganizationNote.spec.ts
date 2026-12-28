import type { OrganizationConnectorNotice } from '#shared/types/organization-connectors.d'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import OrganizationNote from '../../../../../app/components/Profile/Connectors/OrganizationNote.vue'

const LISTED = [{ title: 'Notes', host: 'mcp.notes.example', isShared: false }]

async function mountText(
  notice: Partial<OrganizationConnectorNotice>,
  hasGoogle = false,
) {
  const wrapper = await mountSuspended(OrganizationNote, {
    props: {
      hasGoogle,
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

  it('asks for no sign-in where one account is used', async () => {
    const shared = { ...LISTED[0]!, isShared: true }
    const all = await mountText({ listed: [shared] })
    const some = await mountText({ listed: [shared, ...LISTED] })

    expect(all).toContain('so you do not sign in')
    expect(all).not.toContain('Sign in to')
    expect(some).toContain('Sign in to the others with your own account')
  })

  it('says when no connector works', async () => {
    expect(await mountText({}))
      .toContain('Acme has no connector on its list that you can use')
  })

  it('names Google when it is all that works', async () => {
    expect(await mountText({}, true))
      .toContain('In Acme you can use Google and no other connector')
    expect(await mountText({ listed: LISTED }, true))
      .toContain('In Acme only its connectors work')
  })

  it('says that the rest works in an open organization', async () => {
    const text = await mountText({ rule: 'open', listed: LISTED })

    expect(text).toContain('you can use your connectors, except the ones')
    expect(text).not.toContain('mcp.notes.example')
  })
})
