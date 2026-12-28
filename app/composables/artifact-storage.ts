import { ERROR_CODES, RpcError } from '@besidka/artifacts-protocol'
import type {
  HostStorageHandlers,
  JsonValue,
} from '@besidka/artifacts-protocol'
import type {
  ArtifactStorageSnapshot,
  ArtifactStorageTotals,
} from '#shared/utils/artifacts'
import {
  ARTIFACT_STORAGE_MAX_BYTES,
  ARTIFACT_STORAGE_MAX_KEYS,
  ARTIFACT_STORAGE_MAX_VALUE_BYTES,
  getUtf8ByteLength,
  isArtifactStorageKey,
} from '#shared/utils/artifacts'
import type { ArtifactPanelSource } from '~/composables/artifacts'
import { hasArtifactViewerFeatures } from '~/composables/artifacts'

export interface ArtifactStorageState extends ArtifactStorageTotals {
  persistent: boolean
}

/**
 * - `memory`: the host offers no storage and the runtime keeps values itself.
 * - `draft`: the host keeps the values in the page and sends them nowhere.
 * - `persistent`: the values are saved on the server.
 */
export type ArtifactStorageMode = 'memory' | 'draft' | 'persistent'

export interface ArtifactStorageModeInput {
  loggedIn: boolean
  featureActive: boolean
  consented: boolean
  source: ArtifactPanelSource
  artifactId: string | null | undefined
}

export interface ArtifactStorageSessionInput {
  /** Without an id the session is a draft until `persist()` names one. */
  artifactId: string | null
  /** From `getArtifactViewerQuery()`. */
  query?: { share: string }
  onChange?: (state: ArtifactStorageState) => void
  /**
   * The server already had saved progress for a draft, so the draft was
   * dropped and this session writes nothing. Start a new one.
   */
  onSuperseded?: () => void
}

export interface ArtifactStorageSession {
  handlers: HostStorageHandlers
  ready: () => Promise<void>
  persist: (artifactId: string) => Promise<void>
}

type StorageRequest = <Result>(
  path: string,
  options?: {
    method?: 'GET' | 'PUT' | 'DELETE'
    body?: Record<string, unknown>
    query?: { share: string }
  },
) => Promise<Result>

const writeChains = new Map<string, Promise<unknown>>()

/**
 * Whether the viewer could keep saved progress for this artifact, once they
 * consent: signed in, with their own `artifacts.storage` flag, for a saved
 * artifact that is their own or that they opened inside an organization
 * (BES-826). Public chats and public link viewers never can (BES-506).
 */
export function canArtifactStoreProgress(
  input: Omit<ArtifactStorageModeInput, 'consented'>,
): boolean {
  return input.loggedIn
    && input.featureActive
    && !!input.artifactId
    && hasArtifactViewerFeatures(input.source)
}

/**
 * Persistent storage needs everything in `canArtifactStoreProgress()` and
 * the viewer's consent for saved progress (BES-740). A viewer who could give
 * that consent, now or once the artifact is saved, gets a `draft`: nothing
 * reaches the server, and the values are still there when they choose to
 * save. Everyone else gets `memory`.
 */
export function resolveArtifactStorageMode(
  input: ArtifactStorageModeInput,
): ArtifactStorageMode {
  if (input.consented && canArtifactStoreProgress(input)) {
    return 'persistent'
  }

  return input.loggedIn
    && input.featureActive
    && hasArtifactViewerFeatures(input.source)
    ? 'draft'
    : 'memory'
}

const STORAGE_CALL_PATTERN
  = /\bbesidka\b[\s\S]{0,40}?\bstorage\b|\bstorage\b[^;]{0,60}?\bbesidka\b/

/**
 * Whether the source of an artifact calls `window.besidka.storage`, so the
 * offer to save progress is shown only where it changes something.
 */
export function usesArtifactStorage(source: string): boolean {
  return STORAGE_CALL_PATTERN.test(source)
}

function readStatus(exception: unknown): number {
  const { statusCode, status } = (exception ?? {}) as {
    statusCode?: unknown
    status?: unknown
  }
  const value = [statusCode, status].find((candidate) => {
    return typeof candidate === 'number'
  })

  return typeof value === 'number' ? value : 0
}

function readErrorReason(exception: unknown): string | null {
  const data = (exception as { data?: { data?: { reason?: unknown } } })
    ?.data?.data

  return typeof data?.reason === 'string' ? data.reason : null
}

/**
 * Maps a failed storage route to the JSON-RPC error the runtime turns into
 * a `BesidkaBridgeError`. Server details never reach artifact code: the
 * runtime shows its own text for each code.
 */
export function toStorageRpcError(exception: unknown): RpcError {
  const status = readStatus(exception)

  if (status === 400 || status === 413) {
    return new RpcError(ERROR_CODES.invalidParams, 'Value rejected')
  }

  if (status === 429) {
    return new RpcError(ERROR_CODES.rateLimited, 'Too many saves')
  }

  const reason = readErrorReason(exception)

  if (
    status === 403
    && (reason === 'legal-consent' || reason === 'artifact-consent')
  ) {
    return new RpcError(ERROR_CODES.consentRequired, 'Consent required')
  }

  if (status >= 400 && status < 500) {
    return new RpcError(ERROR_CODES.notAllowed, 'Saving is not allowed')
  }

  return new RpcError(ERROR_CODES.internalError, 'Storage request failed')
}

function cloneValue(value: JsonValue): JsonValue {
  return JSON.parse(JSON.stringify(value))
}

function assertWritableValue(value: JsonValue): void {
  const serialized = JSON.stringify(value)

  if (
    serialized === undefined
    || getUtf8ByteLength(serialized) > ARTIFACT_STORAGE_MAX_VALUE_BYTES
  ) {
    throw new RpcError(ERROR_CODES.invalidParams, 'Value rejected')
  }
}

function assertKey(key: string): void {
  if (!isArtifactStorageKey(key)) {
    throw new RpcError(ERROR_CODES.invalidParams, 'Key rejected')
  }
}

function enqueueWrite<Result>(
  artifactId: string,
  task: () => Promise<Result>,
): Promise<Result> {
  const previous = writeChains.get(artifactId) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(task)
  const settled = next.catch(() => {})

  writeChains.set(artifactId, settled)
  settled.finally(() => {
    if (writeChains.get(artifactId) === settled) {
      writeChains.delete(artifactId)
    }
  })

  return next
}

export function waitForArtifactStorageWrites(artifactId: string) {
  return writeChains.get(artifactId) ?? Promise.resolve()
}

function storagePath(artifactId: string, key?: string): string {
  const base = `/api/v1/artifacts/${encodeURIComponent(artifactId)}/storage`

  return key === undefined ? base : `${base}/${encodeURIComponent(key)}`
}

function createRequest(query?: { share: string }): StorageRequest {
  return (path, options = {}) => {
    return $fetch(path, query ? { ...options, query } : options) as never
  }
}

/**
 * Answers `besidka/storage/*` for one frame session of an artifact.
 *
 * With an artifact id the first request loads the viewer's snapshot once
 * (after any write still in flight from an earlier frame of the same
 * artifact), so `get` and `list` never hit the network again. Writes go to
 * the server one at a time per artifact, so a slow response can never
 * overwrite a newer value, and update the snapshot only after the server
 * accepted them.
 *
 * Without an id the session is a draft: values stay in the page, within the
 * limits of the server, and no request is sent. `persist()` sends them and
 * makes the same session persistent, so the artifact keeps running. A draft
 * never replaces progress that the server already has: then the session
 * stops and calls `onSuperseded`. When sending fails, the next request of the
 * artifact tries again.
 */
export function createArtifactStorageSession(
  input: ArtifactStorageSessionInput,
): ArtifactStorageSession {
  const request = createRequest(input.query)
  const values = new Map<string, JsonValue>()
  const sentDraft = new Map<string, string>()
  const totals: ArtifactStorageTotals = { keys: 0, bytes: 0 }
  let artifactId = input.artifactId
  let isDraft = !input.artifactId
  let isSuperseded = false
  let snapshot: Promise<void> | null = null

  function emitChange() {
    input.onChange?.({ persistent: true, ...totals })
  }

  function setTotals(result: ArtifactStorageTotals) {
    totals.keys = result.keys
    totals.bytes = result.bytes
  }

  function isFromDraft(items: ArtifactStorageSnapshot['items']): boolean {
    return items.every((item) => {
      return sentDraft.get(item.key) === JSON.stringify(item.value)
    })
  }

  async function sendDraft(id: string): Promise<void> {
    for (const [key, value] of values) {
      sentDraft.set(key, JSON.stringify(value))
      setTotals(await request<ArtifactStorageTotals>(
        storagePath(id, key),
        { method: 'PUT', body: { value } },
      ))
    }
  }

  async function synchronize(id: string): Promise<void> {
    const result = await request<ArtifactStorageSnapshot>(storagePath(id))

    if (isDraft && !isFromDraft(result.items)) {
      isSuperseded = true
      input.onSuperseded?.()

      return
    }

    setTotals(result)

    if (isDraft) {
      await sendDraft(id)
      isDraft = false
    } else {
      for (const item of result.items) {
        values.set(item.key, (item.value ?? null) as JsonValue)
      }
    }

    emitChange()
  }

  async function load(): Promise<void> {
    const id = artifactId

    if (id) {
      snapshot ??= enqueueWrite(id, async () => {
        try {
          await synchronize(id)
        } catch (exception) {
          snapshot = null

          throw toStorageRpcError(exception)
        }
      })

      await snapshot
    }

    if (isSuperseded) {
      throw new RpcError(ERROR_CODES.internalError, 'Session replaced')
    }
  }

  function setDraftValue(key: string, value: JsonValue) {
    const others = [...values].filter(([other]) => other !== key)
    const bytes = [...others.map(([, other]) => other), value]
      .reduce<number>((sum, item) => {
        return sum + getUtf8ByteLength(JSON.stringify(item))
      }, 0)

    if (
      others.length >= ARTIFACT_STORAGE_MAX_KEYS
      || bytes > ARTIFACT_STORAGE_MAX_BYTES
    ) {
      throw new RpcError(ERROR_CODES.invalidParams, 'Value rejected')
    }

    values.set(key, value)
  }

  async function persist(id: string): Promise<void> {
    artifactId = id
    await load()
  }

  const handlers: HostStorageHandlers = {
    async get({ key }) {
      await load()

      const value = values.get(key)

      return { value: value === undefined ? null : cloneValue(value) }
    },
    async set({ key, value }) {
      assertKey(key)
      assertWritableValue(value)
      await load()

      const id = artifactId
      const sent = cloneValue(value)

      if (!id) {
        setDraftValue(key, sent)

        return {}
      }

      await enqueueWrite(id, async () => {
        try {
          const result = await request<ArtifactStorageTotals>(
            storagePath(id, key),
            { method: 'PUT', body: { value: sent } },
          )

          values.set(key, sent)
          setTotals(result)
          emitChange()
        } catch (exception) {
          throw toStorageRpcError(exception)
        }
      })

      return {}
    },
    async delete({ key }) {
      assertKey(key)
      await load()

      const id = artifactId

      if (!id) {
        values.delete(key)

        return {}
      }

      await enqueueWrite(id, async () => {
        try {
          const result = await request<ArtifactStorageTotals>(
            storagePath(id, key),
            { method: 'DELETE' },
          )

          values.delete(key)
          setTotals(result)
          emitChange()
        } catch (exception) {
          throw toStorageRpcError(exception)
        }
      })

      return {}
    },
    async list({ prefix }) {
      await load()

      const keys = [...values.keys()].filter((key) => {
        return prefix === undefined || key.startsWith(prefix)
      }).sort()

      return { keys }
    },
  }

  return { handlers, ready: load, persist }
}

/**
 * Deletes every value the current viewer saved for this artifact, after
 * any write still in flight.
 */
export async function resetArtifactStorage(
  artifactId: string,
  query?: { share: string },
): Promise<void> {
  const request = createRequest(query)

  await enqueueWrite(artifactId, async () => {
    await request(storagePath(artifactId), { method: 'DELETE' })
  })
}
