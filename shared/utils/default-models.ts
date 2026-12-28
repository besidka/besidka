import type { Model, Providers } from '#shared/types/providers.d'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { canReadByDefault, findReadAloudModel } from '#shared/utils/read-aloud'
import { isDeepResearchModel } from '#shared/utils/research'
import { findVoiceChatModel } from '#shared/utils/voice-chat'
import { findTranscriptionModel } from '#shared/utils/voice-input'

/**
 * What a site admin can set a default model for. Image generation keeps one
 * default per provider in the code, and deep research always asks.
 */
export const DEFAULT_MODEL_TASKS = [
  'chat',
  'dictation',
  'voice-chat',
  'read-aloud',
  'background',
] as const

export type DefaultModelTask = typeof DEFAULT_MODEL_TASKS[number]

/** A task without a model here uses the default in the code. */
export type DefaultModels = Partial<Record<DefaultModelTask, string>>

export function isDefaultModelTask(value: unknown): value is DefaultModelTask {
  return (DEFAULT_MODEL_TASKS as readonly unknown[]).includes(value)
}

/** Writes text in a chat and can still be used for a new request. */
export function isUsableTextModel(model: Model): boolean {
  return model.modalities.output.includes('text')
    && !model.imageGeneration
    && !isDeepResearchModel(model)
    && !isModelLegacy(model)
}

function findTextModel(providers: Providers, modelId: string): Model | null {
  for (const provider of providers) {
    const model = provider.models.find(({ id }) => id === modelId)

    if (model) {
      return model
    }
  }

  return null
}

/**
 * Whether a model can be the default of a task today. A model of a gateway
 * never can: a gateway is always the choice of the person.
 */
export function isUsableDefaultModel(
  providers: Providers,
  task: DefaultModelTask,
  modelId: string,
): boolean {
  switch (task) {
    case 'chat':
    case 'background': {
      const model = findTextModel(providers, modelId)

      return model !== null && isUsableTextModel(model)
    }
    case 'dictation': {
      const entry = findTranscriptionModel(providers, modelId)

      return !!entry && !entry.gateway && !isModelLegacy(entry.model)
    }
    case 'voice-chat': {
      const model = findVoiceChatModel(modelId)

      return model !== null && !model.gateway
    }
    case 'read-aloud': {
      const model = findReadAloudModel(modelId)

      return model !== null && canReadByDefault(model)
    }
  }
}

/**
 * Keeps the models that can be used today, so a saved default that has
 * retired gives way to the one in the code on its date, without a deploy.
 */
export function toUsableDefaultModels(
  providers: Providers,
  value: unknown,
): DefaultModels {
  if (!value || typeof value !== 'object') {
    return {}
  }

  const saved = value as Record<string, unknown>
  const usable: DefaultModels = {}

  for (const task of DEFAULT_MODEL_TASKS) {
    const modelId = saved[task]

    if (
      typeof modelId === 'string'
      && isUsableDefaultModel(providers, task, modelId)
    ) {
      usable[task] = modelId
    }
  }

  return usable
}
