/** Reads the OpenTelemetry logs that Besidka sent, for assertions. */

type Fields = [number, bigint | Uint8Array][]

export interface ReadOtlpRecord {
  name: string
  body: unknown
  severity: string
  attributes: Record<string, unknown>
}

export interface ReadOtlpLogs {
  resource: Record<string, unknown>
  records: ReadOtlpRecord[]
}

function readFields(bytes: Uint8Array): Fields {
  const fields: Fields = []
  let offset = 0

  function varint(): bigint {
    let value = 0n
    let shift = 0n
    let byte: number

    do {
      byte = bytes[offset]!
      offset += 1
      value |= BigInt(byte & 0x7f) << shift
      shift += 7n
    } while (byte > 0x7f)

    return value
  }

  while (offset < bytes.length) {
    const key = varint()
    const wireType = Number(key & 7n)

    if (wireType === 0) {
      fields.push([Number(key >> 3n), varint()])

      continue
    }

    const size = wireType === 1 ? 8 : Number(varint())

    fields.push([
      Number(key >> 3n),
      bytes.subarray(offset, offset + size),
    ])
    offset += size
  }

  return fields
}

function all(fields: Fields, field: number): Uint8Array[] {
  return fields
    .filter(([number]) => number === field)
    .map(([, value]) => value as Uint8Array)
}

function toText(bytes: Uint8Array | undefined): string {
  return new TextDecoder().decode(bytes)
}

function readValue(bytes: Uint8Array): unknown {
  const [[field, value]] = readFields(bytes) as [
    [number, bigint | Uint8Array],
  ]

  if (field === 1) {
    return toText(value as Uint8Array)
  }

  if (field === 2) {
    return value === 1n
  }

  if (field === 3) {
    return Number(value)
  }

  const double = value as Uint8Array

  return new DataView(double.buffer, double.byteOffset, 8).getFloat64(0, true)
}

function readAttributes(items: Uint8Array[]): Record<string, unknown> {
  return Object.fromEntries(items.map((item) => {
    const fields = readFields(item)

    return [toText(all(fields, 1)[0]), readValue(all(fields, 2)[0]!)]
  }))
}

export function readOtlpLogs(body: Uint8Array): ReadOtlpLogs {
  const resourceLogs = readFields(all(readFields(body), 1)[0]!)
  const scopeLogs = readFields(all(resourceLogs, 2)[0]!)

  return {
    resource: readAttributes(all(readFields(all(resourceLogs, 1)[0]!), 1)),
    records: all(scopeLogs, 2).map((record) => {
      const fields = readFields(record)

      return {
        name: toText(all(fields, 12)[0]),
        body: readValue(all(fields, 5)[0]!),
        severity: toText(all(fields, 3)[0]),
        attributes: readAttributes(all(fields, 6)),
      }
    }),
  }
}
