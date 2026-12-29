import { describe, expect, it } from 'vitest'
import { NO_OFF_OFFER_TOOLS } from '#shared/utils/site-offer-tools'
import {
  BESIDKA_TOOL_FEATURE_GROUPS,
  listOffBesidkaTools,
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

describe('listOffBesidkaTools', () => {
  it('blocks nothing in the personal space or without rules', () => {
    expect(listOffBesidkaTools(null, NO_OFF_OFFER_TOOLS)).toEqual([])
    expect(listOffBesidkaTools(createPolicy({}), NO_OFF_OFFER_TOOLS))
      .toEqual([])
    expect(listOffBesidkaTools(createPolicy({
      research: 'on',
    }), NO_OFF_OFFER_TOOLS)).toEqual([])
  })

  it('blocks the tools that do the work of a group that is off', () => {
    expect(listOffBesidkaTools(createPolicy({
      memory: 'off',
      documents: 'off',
    }), NO_OFF_OFFER_TOOLS)).toEqual([
      'create_document',
      'list_memory',
      'add_memory',
      'update_memory',
    ])
  })

  it('also blocks what the offer of the site turned off', () => {
    const offOfferTools = new Set(['skills', 'google'] as const)
    const skills = [
      'list_skills',
      'get_skill',
      'create_skill',
      'update_skill',
      'rename_skill',
      'import_skill',
      'set_project_skills',
    ]

    expect(listOffBesidkaTools(null, offOfferTools))
      .toEqual(['list_google_connections', ...skills])
    expect(listOffBesidkaTools(createPolicy({
      documents: 'off',
    }), offOfferTools))
      .toEqual(['create_document', 'list_google_connections', ...skills])
  })

  it('leaves out every tool that only takes something away', () => {
    const blockable = Object.keys(BESIDKA_TOOL_FEATURE_GROUPS)

    expect(blockable.filter((toolName) => {
      return /^(delete|remove|disconnect|cancel|unshare|revoke|stop)_/
        .test(toolName)
    })).toEqual([])
  })
})
