import { describe, expect, it } from 'vitest'
import {
  FEATURE_KEYS,
  FEATURE_REGISTRY,
} from '../../../shared/utils/features/registry'
import {
  FEATURES_WITHOUT_ORGANIZATION_SWITCH,
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
  getOrganizationFeatureGroupKey,
  readOrganizationFeatureRules,
} from '../../../shared/utils/organization-features'

describe('organization feature groups', () => {
  it('has a group or a reason for every feature', () => {
    const missing = FEATURE_KEYS.filter((key) => {
      return getOrganizationFeatureGroupKey(key) === null
        && !FEATURES_WITHOUT_ORGANIZATION_SWITCH.includes(key)
    })

    expect(missing).toEqual([])
    expect(FEATURES_WITHOUT_ORGANIZATION_SWITCH.filter((key) => {
      return getOrganizationFeatureGroupKey(key) !== null
    })).toEqual([])
  })

  it('puts a feature in the group of the one above it', () => {
    expect(getOrganizationFeatureGroupKey('artifacts.storage'))
      .toBe('artifacts')
    expect(getOrganizationFeatureGroupKey('google.gmail')).toBe('google')
    expect(getOrganizationFeatureGroupKey('nope')).toBeNull()
  })

  it('turns on for everyone only what spends money', () => {
    for (const key of ORGANIZATION_FEATURE_GROUP_KEYS) {
      for (const flag of ORGANIZATION_FEATURE_GROUPS[key].labs?.flags ?? []) {
        expect(FEATURE_REGISTRY[flag].optIn, flag).toBe('required')
        expect(getOrganizationFeatureGroupKey(flag), flag).toBe(key)
      }
    }

    expect(ORGANIZATION_FEATURE_GROUPS.google.labs).toBeUndefined()
    expect(ORGANIZATION_FEATURE_GROUPS.connectors.labs).toBeUndefined()
  })

  it.each([
    [null, {}],
    ['off', {}],
    [{ google: 'off', skills: 'off' }, { google: 'off', skills: 'off' }],
    [{ google: 'off', voice: 'on' }, { google: 'off' }],
    [{ 'voice-chat': 'on', 'research': 'on' }, { research: 'on' }],
    [{ voice: 'off' }, {
      'dictation': 'off', 'voice-chat': 'off', 'read-aloud': 'off',
    }],
    [{ 'voice': 'off', 'voice-chat': 'on' }, {
      'dictation': 'off', 'read-aloud': 'off',
    }],
    [{ google: 'maybe', gone: 'off', toString: 'off' }, {}],
  ])('reads the saved rules %j', (value, rules) => {
    expect(readOrganizationFeatureRules(value)).toEqual(rules)
  })
})
