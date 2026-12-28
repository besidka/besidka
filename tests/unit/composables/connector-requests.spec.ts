import type {
  DirectoryOrganizationState,
  MemberConnectorRequest,
  OrganizationConnectorListed,
} from '#shared/types/organization-connectors.d'
import { describe, expect, it } from 'vitest'
import {
  getDirectoryAction,
  getOpenRequestsKey,
} from '../../../app/composables/connector-requests'

const listed = (connectionId: string | null) => {
  return [{ id: '5', connectionId } as OrganizationConnectorListed]
}

function state(
  overrides: Partial<DirectoryOrganizationState> = {},
): DirectoryOrganizationState {
  return {
    refusal: 'not-listed',
    organizationConnectorId: null,
    isRequested: false,
    ...overrides,
  }
}

describe('getDirectoryAction', () => {
  const organization = { canAsk: true, listed: listed(null) }

  it('changes nothing outside an organization or without a refusal', () => {
    expect(getDirectoryAction(null, organization)).toBeNull()
    expect(getDirectoryAction(state(), null)).toBeNull()
    expect(getDirectoryAction(state({ refusal: null }), organization))
      .toBeNull()
    expect(getDirectoryAction(state({ refusal: 'closed' }), organization))
      .toBeNull()
  })

  it('offers a request once, and only to who can ask', () => {
    expect(getDirectoryAction(state(), organization)).toBe('request')
    expect(getDirectoryAction(
      state({ refusal: 'other-address' }),
      organization,
    )).toBe('request')
    expect(getDirectoryAction(state({ isRequested: true }), organization))
      .toBe('requested')
    expect(getDirectoryAction(state(), { ...organization, canAsk: false }))
      .toBeNull()
  })

  it('says blocked even when a request is open', () => {
    expect(getDirectoryAction(
      state({ refusal: 'blocked', isRequested: true }),
      organization,
    )).toBe('blocked')
  })

  it('leads to the sign-in of a connector on the list', () => {
    const onList = state({
      refusal: 'own-sign-in', organizationConnectorId: '5',
    })

    expect(getDirectoryAction(onList, organization)).toBe('sign-in')
    expect(getDirectoryAction(onList, {
      canAsk: true, listed: listed('conn5'),
    })).toBe('added')
  })

  it('explains a connector that is off or for other people', () => {
    expect(getDirectoryAction(state({ refusal: 'off' }), organization))
      .toBe('refused')
    expect(getDirectoryAction(state({ refusal: 'person' }), organization))
      .toBe('refused')
  })
})

it('has another key when a request is sent or answered', () => {
  const requests = (status: string) => {
    return { requests: [{ id: '1', status } as MemberConnectorRequest] }
  }

  expect(getOpenRequestsKey(null)).toBe('')
  expect(getOpenRequestsKey(requests('pending')))
    .not.toBe(getOpenRequestsKey(requests('declined')))
})
