import { describe, expect, it } from 'vitest'
import {
  TELEMETRY_ADMIN_ACTIONS,
  isTelemetryAdminAction,
  normalizeTelemetryEndpoint,
  parseTelemetryHeaders,
} from '#shared/utils/organization-telemetry'

describe('the address of a monitoring service', () => {
  it.each([
    ['https://api.axiom.co', 'https://api.axiom.co/v1/logs'],
    ['https://api.axiom.co/', 'https://api.axiom.co/v1/logs'],
    [' https://api.axiom.co/v1/logs ', 'https://api.axiom.co/v1/logs'],
    ['https://API.axiom.co/v1/logs/', 'https://api.axiom.co/v1/logs'],
    [
      'https://otlp-gateway-prod-eu-west-0.grafana.net/otlp',
      'https://otlp-gateway-prod-eu-west-0.grafana.net/otlp/v1/logs',
    ],
    ['https://otel.acme.test:4318', 'https://otel.acme.test:4318/v1/logs'],
  ])('reads %s', (input, endpoint) => {
    expect(normalizeTelemetryEndpoint(input)).toBe(endpoint)
  })

  it.each([
    '',
    'api.axiom.co',
    'http://api.axiom.co',
    'ftp://api.axiom.co',
    'https://user:key@api.axiom.co',
    'https://api.axiom.co/v1/logs?key=secret',
    'https://api.axiom.co/v1/logs#key',
    'https://api.axiom.co/v1/traces',
    'https://api.axiom.co/v1/metrics/',
    `https://api.axiom.co/${'a'.repeat(500)}`,
  ])('refuses "%s"', (input) => {
    expect(normalizeTelemetryEndpoint(input)).toBeNull()
  })
})

describe('the headers with the key', () => {
  it.each([
    ['dd-api-key=abc', [['dd-api-key', 'abc']]],
    [
      'Authorization=Bearer xaat-1,X-Axiom-Dataset=besidka',
      [['authorization', 'Bearer xaat-1'], ['x-axiom-dataset', 'besidka']],
    ],
    [
      'Authorization=Basic%20MTIzOmFiYw==',
      [['authorization', 'Basic MTIzOmFiYw==']],
    ],
    [
      'Authorization: Bearer a%20b\r\nX-Scope-OrgID: 7\n',
      [['authorization', 'Bearer a%20b'], ['x-scope-orgid', '7']],
    ],
    ['x-key=100%', [['x-key', '100%']]],
  ])('reads %j', (input, headers) => {
    expect(parseTelemetryHeaders(input)).toEqual(
      headers.map(([name, value]) => ({ name, value })),
    )
  })

  it.each([
    '',
    'abc',
    'Bearer abc',
    '=abc',
    'x-key=',
    'x-key=a,X-Key=b',
    'x-key=a%0D%0Ax-other: b',
    'x-key=ключ',
    'Content-Type=text/plain',
    'User-Agent=curl',
    'Host=internal.test',
    'Cookie=a=b',
    Array.from({ length: 9 }, (_item, index) => `x-${index}=1`).join(','),
    `x-key=${'a'.repeat(4097)}`,
  ])('refuses %j', (input) => {
    expect(parseTelemetryHeaders(input)).toBeNull()
  })
})

describe('the changes that go out', () => {
  it('has each name once', () => {
    expect(new Set(TELEMETRY_ADMIN_ACTIONS).size)
      .toBe(TELEMETRY_ADMIN_ACTIONS.length)
  })

  it('knows its own names only', () => {
    expect(isTelemetryAdminAction('member-role')).toBe(true)
    expect(isTelemetryAdminAction('toString')).toBe(false)
  })
})
