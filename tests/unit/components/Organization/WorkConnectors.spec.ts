import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import WorkConnectors from '../../../../app/components/Organization/WorkConnectors.vue'
import { WORK_CONNECTORS } from '~~/config/connectors-catalog'

const ADD = 'organization-work-connector-add'

async function mountList(added: { presets?: string[], hosts?: string[] } = {}) {
  const wrapper = await mountSuspended(WorkConnectors, {
    props: {
      entries: WORK_CONNECTORS,
      addedPresetIds: new Set(added.presets),
      addedHosts: new Set(added.hosts),
      isBusy: false,
    },
  })

  return {
    wrapper,
    find: (id: string) => wrapper.find(`[data-testid="${id}"]`),
  }
}

describe('Organization/WorkConnectors', () => {
  it('says how people sign in and what to prepare', async () => {
    const { find } = await mountList()
    const atlassian = find('organization-work-connector-atlassian')

    expect(atlassian.text())
      .toContain('Each person signs in with their own Atlassian account.')
    expect(atlassian.text()).toContain('One shared account is possible.')
    expect(atlassian.text()).toContain('https://besidka.com/**')
    expect(find('organization-work-connector-slack').text())
      .not.toContain('shared account')
    expect(find('organization-work-connector-linear').find('details').exists())
      .toBe(false)
  })

  it('emits what was picked', async () => {
    const { wrapper, find } = await mountList()

    await find(`${ADD}-notion`).trigger('click')

    expect(wrapper.emitted('pick')?.[0]?.[0]).toMatchObject({ id: 'notion' })
  })

  it('marks what the organization has, never its own servers', async () => {
    const { find } = await mountList({
      presets: ['notion'],
      hosts: ['mcp.slack.com', 'gitlab.example.com'],
    })

    expect(find(`${ADD}-notion`).text()).toBe('Added')
    expect(find(`${ADD}-slack`).text()).toBe('Added')
    expect(find(`${ADD}-gitlab`).text()).toBe('Add')
    expect(find(`${ADD}-gitlab-self-managed`).text()).toBe('Add')
  })
})
