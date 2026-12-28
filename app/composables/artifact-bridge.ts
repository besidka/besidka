import { ERROR_CODES, RpcError } from '@besidka/artifacts-protocol'
import type {
  CompleteParams,
  CompleteResult,
} from '@besidka/artifacts-protocol'
import type {
  ArtifactBridgeCompletion,
  ArtifactBridgeInfo,
} from '#shared/utils/artifacts'
import {
  ARTIFACT_BRIDGE_DEFAULT_OUTPUT_TOKENS,
} from '#shared/utils/artifacts'
import type { GatewayId } from '#shared/types/gateways.d'
import { parseError } from 'evlog'
import type { ArtifactPanelSource } from '~/composables/artifacts'
import { hasArtifactViewerFeatures } from '~/composables/artifacts'

export interface ArtifactBridgeModeInput {
  loggedIn: boolean
  featureActive: boolean
  source: ArtifactPanelSource
  artifactId: string | null | undefined
}

export interface ArtifactBridgeModelChoice {
  modelId: string
  gatewayId: GatewayId | null
}

export interface ArtifactBridgeError {
  message: string
  why?: string
  link?: string
}

export interface PendingArtifactCompletion {
  artifactId: string
  title: string
  prompt: string
  system?: string
  maxOutputTokens: number
  allowRemember: boolean
  info: ArtifactBridgeInfo | null
  infoError: ArtifactBridgeError | null
  isLoadingInfo: boolean
  isRunning: boolean
  error: ArtifactBridgeError | null
  lastFailure: RpcError | null
}

interface ArtifactBridgeOptions {
  artifactId: () => string | null | undefined
  title: () => string
  source: () => ArtifactPanelSource
  /** From `getArtifactViewerQuery()`. */
  query?: () => { share: string } | undefined
}

interface PendingHandle {
  resolve: (result: CompleteResult) => void
  reject: (error: RpcError) => void
}

/**
 * `complete()` is offered only to a signed-in viewer with their own
 * `artifacts.llm-bridge` flag (and its Labs opt-in), for a saved artifact
 * that is their own or that they opened inside an organization (BES-826).
 * Public artifacts are view only (BES-506), so public chats and links get no
 * bridge.
 */
export function resolveArtifactBridgeEnabled(
  input: ArtifactBridgeModeInput,
): boolean {
  if (!input.loggedIn || !input.featureActive || !input.artifactId) {
    return false
  }

  return hasArtifactViewerFeatures(input.source)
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

function readReason(exception: unknown): string | null {
  const data = (exception as { data?: { data?: { reason?: unknown } } })
    ?.data?.data

  return typeof data?.reason === 'string' ? data.reason : null
}

/**
 * Maps a failed bridge route to the JSON-RPC error the runtime shows to
 * artifact code. Server text never reaches the artifact: the runtime has its
 * own message per code.
 */
export function toBridgeRpcError(exception: unknown): RpcError {
  const status = readStatus(exception)
  const reason = readReason(exception)

  if (status === 429) {
    return new RpcError(ERROR_CODES.rateLimited, 'Too many AI requests')
  }

  if (
    status === 403
    && (
      reason === 'legal-consent'
      || reason === 'transfer-consent'
      || reason === 'artifact-consent'
    )
  ) {
    return new RpcError(ERROR_CODES.consentRequired, 'Consent required')
  }

  if (status >= 400 && status < 500) {
    return new RpcError(ERROR_CODES.notAllowed, 'AI request not allowed')
  }

  return new RpcError(ERROR_CODES.internalError, 'AI request failed')
}

function toBridgeError(exception: unknown): ArtifactBridgeError {
  const parsed = parseError(exception)

  return {
    message: parsed.message || 'The AI request failed',
    why: parsed.why,
    link: parsed.link,
  }
}

function declined(): RpcError {
  return new RpcError(ERROR_CODES.declinedByViewer, 'Declined by the viewer')
}

/**
 * The parent side of `window.besidka.complete()`. Every call waits for the
 * viewer in a confirmation modal that shows the full prompt and system
 * text, unless the viewer ticked "Don't ask again" for this artifact in
 * this panel session (owner chats only; forgotten when the frame closes).
 * One request is held at a time: a second call while the modal is open is
 * refused as rate-limited, and closing the frame declines the open one. The
 * first request also asks for the consent for AI requests from artifacts
 * (BES-740), which is saved before anything is sent.
 */
export function useArtifactBridge(options: ArtifactBridgeOptions) {
  const { giveArtifactConsent } = useLegalConsent()
  const pending = shallowRef<PendingArtifactCompletion | null>(null)
  let handle: PendingHandle | null = null
  let rememberedChoice: ArtifactBridgeModelChoice | null = null
  let isBusy = false
  let generation = 0

  function patchPending(changes: Partial<PendingArtifactCompletion>) {
    if (pending.value) {
      pending.value = { ...pending.value, ...changes }
    }
  }

  async function requestCompletion(
    artifactId: string,
    params: CompleteParams,
    choice: ArtifactBridgeModelChoice,
  ): Promise<ArtifactBridgeCompletion> {
    const query = options.query?.()

    return await $fetch(
      `/api/v1/artifacts/${encodeURIComponent(artifactId)}/complete`,
      {
        method: 'POST',
        ...(query ? { query } : {}),
        body: {
          prompt: params.prompt,
          ...(params.system ? { system: params.system } : {}),
          modelId: choice.modelId,
          ...(choice.gatewayId ? { gatewayId: choice.gatewayId } : {}),
          maxOutputTokens: params.maxOutputTokens
            ?? ARTIFACT_BRIDGE_DEFAULT_OUTPUT_TOKENS,
        },
      },
    ) as ArtifactBridgeCompletion
  }

  async function loadInfo(artifactId: string) {
    try {
      const path = `/api/v1/artifacts/${encodeURIComponent(artifactId)}/bridge`
      const query = options.query?.()
      const info = await (query
        ? $fetch(path, { query })
        : $fetch(path)) as ArtifactBridgeInfo

      patchPending({ info, isLoadingInfo: false })
    } catch (exception) {
      patchPending({
        infoError: toBridgeError(exception),
        isLoadingInfo: false,
        lastFailure: toBridgeRpcError(exception),
      })
    }
  }

  function settle() {
    pending.value = null
    handle = null
    isBusy = false
  }

  async function complete(params: CompleteParams): Promise<CompleteResult> {
    const artifactId = options.artifactId()

    if (!artifactId) {
      throw new RpcError(ERROR_CODES.notAllowed, 'Artifact not saved')
    }

    if (isBusy) {
      throw new RpcError(ERROR_CODES.rateLimited, 'Another request is open')
    }

    if (rememberedChoice) {
      const callGeneration = generation

      isBusy = true

      try {
        const result = await requestCompletion(
          artifactId,
          params,
          rememberedChoice,
        )

        return { text: result.text }
      } catch (exception) {
        if (callGeneration === generation) {
          rememberedChoice = null
        }

        throw toBridgeRpcError(exception)
      } finally {
        if (callGeneration === generation) {
          isBusy = false
        }
      }
    }

    isBusy = true

    return await new Promise<CompleteResult>((resolve, reject) => {
      handle = { resolve, reject }
      pending.value = {
        artifactId,
        title: options.title(),
        prompt: params.prompt,
        system: params.system,
        maxOutputTokens: params.maxOutputTokens
          ?? ARTIFACT_BRIDGE_DEFAULT_OUTPUT_TOKENS,
        allowRemember: options.source() === 'owner',
        info: null,
        infoError: null,
        isLoadingInfo: true,
        isRunning: false,
        error: null,
        lastFailure: null,
      }
      loadInfo(artifactId)
    })
  }

  async function allow(
    choice: ArtifactBridgeModelChoice,
    remember: boolean,
    givesConsent: boolean = false,
  ) {
    const current = pending.value
    const currentHandle = handle

    if (!current || !currentHandle || current.isRunning) {
      return
    }

    patchPending({ isRunning: true, error: null })

    if (givesConsent) {
      const isSaved = await giveArtifactConsent('ai')

      if (handle !== currentHandle) {
        return
      }

      if (!isSaved) {
        patchPending({ isRunning: false })

        return
      }

      patchPending({
        info: current.info && { ...current.info, consentGranted: true },
      })
    }

    try {
      const result = await requestCompletion(
        current.artifactId,
        {
          prompt: current.prompt,
          system: current.system,
          maxOutputTokens: current.maxOutputTokens,
        },
        choice,
      )

      if (handle !== currentHandle) {
        return
      }

      if (remember && current.allowRemember) {
        rememberedChoice = choice
      }

      currentHandle.resolve({ text: result.text })
      settle()
    } catch (exception) {
      if (handle !== currentHandle) {
        return
      }

      patchPending({
        isRunning: false,
        error: toBridgeError(exception),
        lastFailure: toBridgeRpcError(exception),
      })
    }
  }

  function cancel() {
    const current = pending.value

    if (!handle) {
      return
    }

    if (current?.isRunning) {
      return
    }

    handle.reject(current?.lastFailure ?? declined())
    settle()
  }

  function dispose() {
    generation += 1
    handle?.reject(declined())
    settle()
    rememberedChoice = null
  }

  return { pending, complete, allow, cancel, dispose }
}
