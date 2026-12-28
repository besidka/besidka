import { describe, expect, it } from 'vitest'
import {
  BESIDKA_TOOL_FEATURE_GROUPS,
  listBesidkaToolsOffByOrganization,
} from '~~/server/utils/besidka-tools/organization-gate'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'

function createPolicy(
  featureRules: OrganizationPolicy['featureRules'],
): OrganizationPolicy {
  return {
    organizationName: 'Acme',
    featureRules,
    blockedFeatures: new Set(),
    allowedModels: null,
    hiddenProviders: new Set(),
    highestPrice: null,
    offTools: new Set(),
    isPaidByOrganization: true,
    isSuspended: false,
  }
}

describe('listBesidkaToolsOffByOrganization', () => {
  it('blocks nothing in the personal space or without rules', () => {
    expect(listBesidkaToolsOffByOrganization(null)).toEqual([])
    expect(listBesidkaToolsOffByOrganization(createPolicy({}))).toEqual([])
    expect(listBesidkaToolsOffByOrganization(createPolicy({
      research: 'on',
    }))).toEqual([])
  })

  it('blocks the tools that do the work of a group that is off', () => {
    expect(listBesidkaToolsOffByOrganization(createPolicy({
      memory: 'off',
      documents: 'off',
    }))).toEqual([
      'create_document',
      'list_memory',
      'add_memory',
      'update_memory',
    ])
  })

  it('leaves out every tool that only takes something away', () => {
    const blockable = Object.keys(BESIDKA_TOOL_FEATURE_GROUPS)

    expect(blockable.filter((toolName) => {
      return /^(delete|remove|disconnect|cancel|unshare|revoke|stop)_/
        .test(toolName)
    })).toEqual([])
  })
})
