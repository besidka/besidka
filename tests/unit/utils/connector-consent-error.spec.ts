import { describe, expect, it } from 'vitest'
import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import {
  nameConnectorConsentError,
  readConnectorConsentRefusal,
} from '../../../app/utils/connector-consent-error'

const connectors = [
  { id: 'conn1', title: 'Linear' },
  { id: 'conn2', title: 'Notion' },
]

function refusal(connectorIds: string[]): ChatErrorPayload {
  return { code: 'connector-consent-required', message: '', connectorIds }
}

describe('connector-consent-error', () => {
  it('reads the ids of a refusal, also from the older single field', () => {
    expect(readConnectorConsentRefusal({
      data: {
        code: 'CONNECTOR_CONSENT_REQUIRED',
        connectorId: 'conn1',
        connectorIds: ['conn1', 'conn2'],
      },
    })).toEqual(['conn1', 'conn2'])
    expect(readConnectorConsentRefusal({
      data: { code: 'CONNECTOR_CONSENT_REQUIRED', connectorId: 'conn1' },
    })).toEqual(['conn1'])
  })

  it('ignores every other body', () => {
    expect(readConnectorConsentRefusal(null)).toBeNull()
    expect(readConnectorConsentRefusal({ message: 'Failed' })).toBeNull()
    expect(readConnectorConsentRefusal({
      data: { code: 'TRANSFER_CONSENT_REQUIRED' },
    })).toBeNull()
  })

  it('names one connector', () => {
    expect(nameConnectorConsentError(refusal(['conn1']), connectors))
      .toMatchObject({
        message: 'Linear needs your consent',
        fix: 'Review the consent, or turn the connector off in this chat.',
      })
  })

  it('names several connectors', () => {
    expect(nameConnectorConsentError(refusal(['conn1', 'conn2']), connectors))
      .toMatchObject({
        message: 'Linear and Notion need your consent',
        fix: 'Review the consent, or turn these connectors off in this chat.',
      })
  })

  it('stays general when a name is not known', () => {
    expect(nameConnectorConsentError(refusal(['conn1']), []).message)
      .toBe('A connector in this chat needs your consent')
    expect(nameConnectorConsentError(refusal(['conn1', 'x']), connectors)
      .message).toBe('Some connectors in this chat need your consent')
  })

  it('leaves other errors unchanged', () => {
    const error: ChatErrorPayload = { code: 'unknown', message: 'Failed' }

    expect(nameConnectorConsentError(error, connectors)).toBe(error)
  })
})
