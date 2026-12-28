import { describe, expect, it } from 'vitest'
import {
  encodeOtlpLogs,
  hasRefusedRecords,
} from '~~/server/utils/organizations/telemetry/otlp'

/**
 * The bytes come from the official `opentelemetry-proto` package for Python,
 * given the same logs.
 */
const OFFICIAL_REQUEST = 'Cv0BChsKGQoMc2VydmljZS5uYW1lEgkKB2Jlc2lka2ES3QEKGQoU'
  + 'YmVzaWRrYS5vcmdhbml6YXRpb24SATESiQEJwLSk9dZl9RgQCRoESU5GTyoMCgrQl9Cw0L/Q'
  + 'uNGCMg4KB3VzZXIuaWQSAwoBNzIQCgZ0b2tlbnMSBhiA5JfQEjIKCgR6ZXJvEgIYADIRCgRj'
  + 'b3N0EgkhmpmZmZmZiT8yDwoJZXN0aW1hdGVkEgIQAFnAtKT11mX1GGINYmVzaWRrYS51c2Fn'
  + 'ZRI0CcC0pPXWZfUYEBEaBUVSUk9SKggKBkZhaWxlZFnAtKT11mX1GGINYmVzaWRrYS5lcnJv'
  + 'cg=='
const OFFICIAL_REFUSAL = 'CgYIrAISAXg='
const OFFICIAL_WARNING = 'ChASDm9ubHkgYSB3YXJuaW5n'
const PROTOBUF = 'application/x-protobuf'

function toBytes(base64: string) {
  return new Uint8Array(Buffer.from(base64, 'base64'))
}

function toText(value: string) {
  return new TextEncoder().encode(value)
}

describe('OpenTelemetry logs in Protobuf', () => {
  it('writes the same bytes as the official library', () => {
    const time = new Date(1798455600123)
    const encoded = encodeOtlpLogs({
      resource: { 'service.name': 'besidka' },
      scope: { name: 'besidka.organization', version: '1' },
      records: [
        {
          time,
          name: 'besidka.usage',
          body: 'Запит',
          severity: 'INFO',
          attributes: {
            'user.id': '7',
            'user.email': null,
            'tokens': 5_000_000_000,
            'zero': 0,
            'cost': { double: 0.0125 },
            'estimated': false,
            'left.out': undefined,
          },
        },
        {
          time,
          name: 'besidka.error',
          body: 'Failed',
          severity: 'ERROR',
          attributes: {},
        },
      ],
    })

    expect(Buffer.from(encoded).toString('base64')).toBe(OFFICIAL_REQUEST)
  })

  it('sees that a service refused some records', () => {
    expect(hasRefusedRecords(toBytes(OFFICIAL_REFUSAL), PROTOBUF)).toBe(true)
    expect(hasRefusedRecords(
      toText('{"partialSuccess":{"rejectedLogRecords":"2"}}'),
      'application/json; charset=utf-8',
    )).toBe(true)
  })

  it.each([
    ['nothing', new Uint8Array(), PROTOBUF],
    ['a warning only', toBytes(OFFICIAL_WARNING), PROTOBUF],
    ['broken Protobuf', new Uint8Array([10, 255, 255]), PROTOBUF],
    ['an empty object', toText('{}'), 'application/json'],
    ['null', toText('null'), 'application/json'],
    ['broken JSON', toText('{"partial'), 'application/json'],
    ['zero in JSON', toText('{"partialSuccess":{}}'), 'application/json'],
    ['a text of its own', toText('ok'), 'text/plain'],
    ['no type', toBytes(OFFICIAL_REFUSAL), null],
  ])('takes %s as a success', (_name, body, type) => {
    expect(hasRefusedRecords(body, type)).toBe(false)
  })
})
