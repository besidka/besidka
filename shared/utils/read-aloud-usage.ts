import type {
  MessageReadAloud,
  ReadAloudUsage,
} from '#shared/types/read-aloud.d'

/** Adds the usage of one piece to the record of a message. */
export function addReadAloudUsage(
  record: MessageReadAloud | null | undefined,
  usage: ReadAloudUsage,
): MessageReadAloud {
  const { model, ...added } = usage
  const saved = record?.[model]

  return {
    ...record,
    [model]: {
      route: added.route,
      characters: (saved?.characters ?? 0) + added.characters,
      seconds: (saved?.seconds ?? 0) + added.seconds,
      requests: (saved?.requests ?? 0) + added.requests,
      cost: (saved?.cost ?? 0) + added.cost,
    },
  }
}

export function sumReadAloudCost(
  record: MessageReadAloud | null | undefined,
): number {
  return Object.values(record ?? {}).reduce((sum, entry) => {
    return sum + entry.cost
  }, 0)
}

export function sumReadAloudSeconds(
  record: MessageReadAloud | null | undefined,
): number {
  return Object.values(record ?? {}).reduce((sum, entry) => {
    return sum + entry.seconds
  }, 0)
}
