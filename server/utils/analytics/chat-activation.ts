import { createRequestLogger } from 'evlog'
import type { ActivationOutcome } from '~~/server/utils/analytics/activation'
import {
  recordFirstChatMessageActivation,
  recordFirstSendAttemptActivation,
  recordFirstSendFailedActivation,
} from '~~/server/utils/analytics/activation'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'

interface ChatActivationTrackingInput {
  userId: number
  providerId: string
  path: string
  parentRequestId?: string
  waitUntil?: (promise: Promise<unknown>) => void
}

interface FirstSendFailureTrackingInput extends ChatActivationTrackingInput {
  errorCode: string
}

type ChatActivationRecorder = (
  logger: LoggerLike,
) => Promise<ActivationOutcome>

/**
 * Runs on its own standalone wide event so the chat's AI cost event never
 * waits on activation D1 work, and ships that event only when the activation
 * actually fired or failed, never for the steady-state skip.
 */
async function trackChatActivation(
  input: ChatActivationTrackingInput,
  record: ChatActivationRecorder,
): Promise<void> {
  try {
    const activationLogger = createRequestLogger({
      method: 'POST',
      path: input.path,
      waitUntil: input.waitUntil,
    })

    activationLogger.set({
      operation: 'activation',
      service: 'app',
      feature: 'chat',
      _parentRequestId: input.parentRequestId,
      userId: input.userId,
    })

    const outcome = await record(activationLogger)

    if (outcome === 'skipped') {
      return
    }

    const wideEvent = activationLogger.emit({
      message: outcome === 'fired'
        ? 'Activation recorded'
        : 'Activation failed',
      status: 200,
    })

    if (wideEvent && input.waitUntil) {
      await shipWideEventToAxiom(wideEvent)
    }
  } catch {
    return
  }
}

export async function trackFirstChatMessage(
  input: ChatActivationTrackingInput,
): Promise<void> {
  await trackChatActivation(input, (logger) => {
    return recordFirstChatMessageActivation(
      input.userId,
      input.providerId,
      logger,
    )
  })
}

export async function trackFirstSendAttempt(
  input: ChatActivationTrackingInput,
): Promise<void> {
  await trackChatActivation(input, (logger) => {
    return recordFirstSendAttemptActivation(
      input.userId,
      input.providerId,
      logger,
    )
  })
}

export async function trackFirstSendFailure(
  input: FirstSendFailureTrackingInput,
): Promise<void> {
  await trackChatActivation(input, (logger) => {
    return recordFirstSendFailedActivation(
      input.userId,
      input.providerId,
      input.errorCode,
      logger,
    )
  })
}
