import type {
  FinishReason,
  StopCondition,
  TextStreamPart,
  ToolSet,
} from 'ai'
import { streamText } from 'ai'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  fitToSmallBalance,
  limitResearchOutput,
} from '~~/server/utils/research/custom/reasoning'
import { waitOutRateLimits } from '~~/server/utils/research/custom/rate-limit'

export interface ResearchGeneration {
  /** The text after the last tool call. */
  text: string
  finishReason: FinishReason | null
  /** What stopped the generation early, if anything did. */
  error: unknown
}

export interface GenerateResearchTextInput {
  model: ResearchModel
  instructions: string
  prompt: string
  /** The answer and its reasoning together. */
  maxOutputTokens: number
  tracker: ResearchTracker
  signal: AbortSignal
  /**
   * How long a request may wait for its turn. The plan has no such wait: it is
   * the first request of a run and has nobody to wait for.
   */
  maxRateLimitWaitMs?: number
  tools?: ToolSet
  stopWhen?: Array<StopCondition<ToolSet>>
  /** Sees every part of the answer as it arrives. */
  onPart?: (part: TextStreamPart<ToolSet>) => Promise<void> | void
}

/**
 * Runs one generation and counts every model request in it, also when it ends
 * with an error. It streams because a long answer that sends nothing for 100
 * seconds is cut off on its way, and because the part that did arrive can
 * still be used.
 */
export async function generateResearchText(
  input: GenerateResearchTextInput,
): Promise<ResearchGeneration> {
  const { model, tracker, signal } = input
  const limits = limitResearchOutput({
    maxOutputTokens: Math.min(input.maxOutputTokens, model.outputLimit),
    reasoningLevel: model.reasoningLevel,
    thinkingBudgetProvider: model.thinkingBudgetProvider,
    providerOptions: model.providerOptions,
  })
  const languageModel = fitToSmallBalance(model.model, model.reasoningLevel)
  const generation: ResearchGeneration = {
    text: '',
    finishReason: null,
    error: undefined,
  }

  /**
   * A provider bills a request that was cut off, also before its first word:
   * it has read the prompt and may be reasoning.
   */
  const request: { state: 'none' | 'sent' | 'answering' } = { state: 'none' }

  try {
    const result = streamText({
      model: input.maxRateLimitWaitMs
        ? waitOutRateLimits(languageModel, {
          maxWaitMs: input.maxRateLimitWaitMs,
          signal,
          onRefused: () => {
            request.state = 'none'
          },
          onRepeated: () => {
            request.state = 'sent'
          },
        })
        : languageModel,
      reasoning: model.reasoning,
      providerOptions: limits.providerOptions,
      instructions: input.instructions,
      prompt: input.prompt,
      maxOutputTokens: limits.maxOutputTokens,
      abortSignal: signal,
      ...(input.tools ? { tools: input.tools } : {}),
      ...(input.stopWhen ? { stopWhen: input.stopWhen } : {}),
      prepareStep: () => {
        request.state = 'sent'

        return undefined
      },
      onError: ({ error }) => {
        generation.error = error
      },
    })

    for await (const part of result.stream) {
      await input.onPart?.(part)

      if (part.type === 'start-step') {
        generation.text = ''
        request.state = 'answering'
      } else if (part.type === 'text-delta') {
        generation.text += part.text
      } else if (part.type === 'finish-step') {
        generation.finishReason = part.finishReason
        request.state = 'none'
        tracker.recordRequest(part.usage, part.providerMetadata)
        await tracker.save()
      } else if (part.type === 'error') {
        generation.error = part.error
      } else if (part.type === 'abort') {
        generation.error = signal.reason
          ?? new DOMException('The step was stopped.', 'AbortError')
      }
    }
  } catch (exception) {
    generation.error = exception
  }

  if (
    request.state === 'answering'
    || (request.state === 'sent' && signal.aborted)
  ) {
    tracker.recordBrokenRequest()
  }

  generation.text = generation.text.trim()

  return generation
}
