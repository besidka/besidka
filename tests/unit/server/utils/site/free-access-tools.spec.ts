import type { Tools } from '#shared/types/chats.d'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { describe, expect, it, vi } from 'vitest'
import {
  assertGoogleDataOnSiteKey,
  assertPartsOnSiteKey,
  assertToolsOnSiteKey,
  withoutOffOfferFeatures,
  withoutOffOfferTools,
} from '~~/server/utils/site/free-access-tools'

const personal: Pick<KeyScope, 'space'> = { space: { type: 'personal' } }
const organization = {
  space: { type: 'organization', id: 3 },
} as unknown as Pick<KeyScope, 'space'>
const REFUSAL = { status: 400, code: 'free-access-tool-off' }

function read(check: () => void): unknown {
  try {
    check()

    return null
  } catch (exception) {
    return exception
  }
}

describe('tools of a provider on a key of the site', () => {
  it.each<Tools[number]>([
    'web_search', 'image_generation', 'code_execution',
  ])('refuses %s without the switches of an offer', (tool) => {
    expect(read(() => assertToolsOnSiteKey(personal, [tool])))
      .toMatchObject({ ...REFUSAL, message: 'This tool needs your own key' })
  })

  it('refuses only what the offer turned off', () => {
    const off = new Set(['web-search'] as const)

    expect(read(() => {
      assertToolsOnSiteKey(personal, ['image_generation'], off)
    })).toBeNull()
    expect(read(() => assertToolsOnSiteKey(personal, ['web_search'], off)))
      .toMatchObject(REFUSAL)
    expect(withoutOffOfferTools(
      ['web_search', 'web_search_exa', 'image_generation'],
      off,
    )).toEqual(['web_search_exa', 'image_generation'])
  })

  it('leaves a search on an own key alone', () => {
    expect(read(() => {
      assertToolsOnSiteKey(personal, ['web_search_brave', 'web_search_exa'])
    })).toBeNull()
  })

  it('names no own key in an organization, which may forbid it', () => {
    const refusal = read(() => {
      assertToolsOnSiteKey(organization, ['web_search'])
    })

    expect(refusal).toMatchObject(REFUSAL)
    expect(JSON.stringify(refusal)).not.toContain('own key')
  })
})

describe('what a person adds to a message', () => {
  const skill = {
    type: 'data-skill-invocation',
    data: { skillId: 'skill-1', name: 'style', version: 1 },
  }
  const artifact = {
    type: 'data-artifact-attachment',
    data: { artifactId: 'a-1', version: 1, kind: 'html', title: 'Page' },
  }

  it.each([
    ['skills', skill],
    ['artifacts', artifact],
  ] as const)('follows the switch of %s', (key, part) => {
    const parts = [{ type: 'text', text: 'Hello' }, part]

    expect(read(() => {
      assertPartsOnSiteKey(personal, parts, new Set([key]))
    })).toMatchObject({ ...REFUSAL, why: expect.stringContaining(key) })
    expect(read(() => assertPartsOnSiteKey(personal, parts, new Set())))
      .toBeNull()
    expect(read(() => {
      assertPartsOnSiteKey(personal, [parts[0]], new Set([key]))
    })).toBeNull()
  })
})

it('keeps Google data away while Google is off', () => {
  expect(read(() => {
    assertGoogleDataOnSiteKey(personal, new Set(['google']))
  })).toMatchObject({ ...REFUSAL, fix: expect.stringContaining('new chat') })
  expect(read(() => assertGoogleDataOnSiteKey(personal, new Set())))
    .toBeNull()
})

it('turns every feature under a switch off', () => {
  const isFeatureActive = vi.fn(() => true)
  const features = withoutOffOfferFeatures(
    { isFeatureActive },
    new Set(['google', 'artifacts']),
  )

  for (const flag of [
    'google.drive', 'google.byo', 'google.gmail', 'google.calendar',
    'google.docs-edit', 'artifacts', 'artifacts.storage',
  ] as const) {
    expect(features.isFeatureActive(flag), flag).toBe(false)
  }

  expect(isFeatureActive).not.toHaveBeenCalled()
  expect(features.isFeatureActive('documents')).toBe(true)
  expect(features.isFeatureActive('tool-approvals')).toBe(true)
})
