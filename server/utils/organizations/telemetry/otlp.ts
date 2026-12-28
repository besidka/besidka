/**
 * OpenTelemetry logs in Protobuf, the one format that every service with an
 * OTLP address takes. JSON is optional there, and some services refuse it. Only
 * the few fields that Besidka sends are here, with their numbers from
 * `opentelemetry/proto/logs/v1/logs.proto`.
 */

export type OtlpValue = string | boolean | number | { double: number }

/** Null and undefined leave the attribute out. */
export type OtlpAttributes = Record<string, OtlpValue | null | undefined>

export interface OtlpLogRecord {
  time: Date
  /** The name of the event, such as `besidka.usage`. */
  name: string
  body: string
  severity: 'INFO' | 'ERROR'
  attributes: OtlpAttributes
}

export interface OtlpLogs {
  resource: OtlpAttributes
  scope: { name: string, version: string }
  records: readonly OtlpLogRecord[]
}

const VARINT = 0
const FIXED64 = 1
const BYTES = 2
const SEVERITY_NUMBERS = { INFO: 9, ERROR: 17 }
const encoder = new TextEncoder()

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((size, part) => {
    return size + part.length
  }, 0))
  let offset = 0

  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }

  return result
}

function varint(value: bigint): Uint8Array {
  const bytes: number[] = []
  let rest = BigInt.asUintN(64, value)

  while (rest > 0x7fn) {
    bytes.push(Number(rest & 0x7fn) | 0x80)
    rest >>= 7n
  }

  bytes.push(Number(rest))

  return Uint8Array.from(bytes)
}

function tag(field: number, wireType: number): Uint8Array {
  return varint(BigInt(field << 3 | wireType))
}

function integerField(field: number, value: bigint): Uint8Array {
  return concat([tag(field, VARINT), varint(value)])
}

function bytesField(field: number, value: Uint8Array): Uint8Array {
  return concat([tag(field, BYTES), varint(BigInt(value.length)), value])
}

function textField(field: number, value: string): Uint8Array {
  return bytesField(field, encoder.encode(value))
}

function timeField(field: number, time: Date): Uint8Array {
  const value = new DataView(new ArrayBuffer(8))

  value.setBigUint64(0, BigInt(time.getTime()) * 1_000_000n, true)

  return concat([tag(field, FIXED64), new Uint8Array(value.buffer)])
}

function doubleField(field: number, double: number): Uint8Array {
  const value = new DataView(new ArrayBuffer(8))

  value.setFloat64(0, double, true)

  return concat([tag(field, FIXED64), new Uint8Array(value.buffer)])
}

function encodeValue(value: OtlpValue): Uint8Array {
  if (typeof value === 'string') {
    return textField(1, value)
  }

  if (typeof value === 'boolean') {
    return integerField(2, value ? 1n : 0n)
  }

  return typeof value === 'number'
    ? integerField(3, BigInt(Math.round(value)))
    : doubleField(4, value.double)
}

function attributeFields(
  field: number,
  attributes: OtlpAttributes,
): Uint8Array[] {
  return Object.entries(attributes).flatMap(([key, value]) => {
    return value === null || value === undefined
      ? []
      : [bytesField(field, concat([
        textField(1, key),
        bytesField(2, encodeValue(value)),
      ]))]
  })
}

function encodeRecord(record: OtlpLogRecord): Uint8Array {
  return concat([
    timeField(1, record.time),
    integerField(2, BigInt(SEVERITY_NUMBERS[record.severity])),
    textField(3, record.severity),
    bytesField(5, encodeValue(record.body)),
    ...attributeFields(6, record.attributes),
    timeField(11, record.time),
    textField(12, record.name),
  ])
}

/** The body of a `POST` to `/v1/logs`, an `ExportLogsServiceRequest`. */
export function encodeOtlpLogs(
  { records, resource, scope }: OtlpLogs,
): Uint8Array<ArrayBuffer> {
  const scopeLogs = concat([
    bytesField(1, concat([
      textField(1, scope.name),
      textField(2, scope.version),
    ])),
    ...records.map(record => bytesField(2, encodeRecord(record))),
  ])

  return concat([bytesField(1, concat([
    bytesField(1, concat(attributeFields(1, resource))),
    bytesField(2, scopeLogs),
  ]))])
}

function readVarint(
  bytes: Uint8Array,
  start: number,
): { value: bigint, end: number } | null {
  let value = 0n

  for (let index = 0; index < 10; index += 1) {
    const byte = bytes[start + index]

    if (byte === undefined) {
      return null
    }

    value |= BigInt(byte & 0x7f) << BigInt(index * 7)

    if (byte < 0x80) {
      return { value, end: start + index + 1 }
    }
  }

  return null
}

/** The number in a varint field of a message, or its bytes. */
function findField(
  bytes: Uint8Array,
  field: number,
): { value: bigint, bytes: Uint8Array | null } | null {
  let offset = 0

  while (offset < bytes.length) {
    const key = readVarint(bytes, offset)
    const value = key && readVarint(bytes, key.end)

    if (!key || !value) {
      return null
    }

    const wireType = Number(key.value & 7n)

    if (wireType !== VARINT && wireType !== BYTES) {
      return null
    }

    const end = value.end + (wireType === BYTES ? Number(value.value) : 0)

    if (Number(key.value >> 3n) === field) {
      return {
        value: value.value,
        bytes: wireType === BYTES ? bytes.subarray(value.end, end) : null,
      }
    }

    offset = end
  }

  return null
}

/**
 * True when a service answers that it dropped some of the records. Services
 * answer in Protobuf or in JSON, and some with a text of their own, which says
 * nothing.
 */
export function hasRefusedRecords(
  body: Uint8Array,
  contentType: string | null,
): boolean {
  if (contentType?.includes('json')) {
    try {
      const answer = JSON.parse(new TextDecoder().decode(body)) as {
        partialSuccess?: { rejectedLogRecords?: unknown }
      } | null

      return Number(answer?.partialSuccess?.rejectedLogRecords ?? 0) > 0
    } catch {
      return false
    }
  }

  if (!contentType?.includes('protobuf')) {
    return false
  }

  const partialSuccess = findField(body, 1)?.bytes

  return partialSuccess
    ? (findField(partialSuccess, 1)?.value ?? 0n) > 0n
    : false
}
