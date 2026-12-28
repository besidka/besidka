import type { DefaultModelTask } from '#shared/utils/default-models'
import type { LifecycleModel } from '#shared/utils/model-lifecycle'
import type { AdminChangeEntry, AdminChangeSummary } from '~/utils/admin-list'
import { isDefaultModelTask } from '#shared/utils/default-models'
import { getModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { getProviders } from '#shared/utils/providers'
import {
  canReadByDefault,
  findReadAloudModel,
  summarizeReadAloudPrice,
} from '#shared/utils/read-aloud'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import {
  findVoiceChatModel,
  summarizeVoiceChatPrice,
} from '#shared/utils/voice-chat'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'
import {
  findTranscriptionModel,
  listTranscriptionModels,
} from '#shared/utils/voice-input'
import { describeUnknownAdminChange, readAdminRecord } from '~/utils/admin-list'
import {
  getDeprecationNotice,
  getRetireNotice,
} from '~/utils/retirement-notice'

export const ADMIN_DEFAULT_MODELS_HISTORY_KEY = 'admin-default-models-history'

export interface DefaultModelTaskText {
  title: string
  description: string
  /** What the task uses while nothing is set. */
  builtIn: string
  /** For a person who has no key for the provider of the default. */
  withoutKey: string
  /** The same while nothing is set, if that task then names a model. */
  withoutKeyBuiltIn?: string
}

export const DEFAULT_MODEL_TASK_TEXTS: Record<
  DefaultModelTask,
  DefaultModelTaskText
> = {
  'chat': {
    title: 'Chat',
    description: 'The model that answers in a new chat.',
    builtIn: 'Built-in default',
    withoutKey: 'get the built-in default if they have a key for it, else a '
      + 'low-cost model of a provider they have a key for. With no keys at '
      + 'all, they see this model and a note to add a key.',
    withoutKeyBuiltIn: 'get a low-cost model of a provider they have a key '
      + 'for. With no keys at all, they see this model and a note to add a '
      + 'key.',
  },
  'dictation': {
    title: 'Dictation',
    description: 'The model that turns speech into text in the message field.',
    builtIn: 'Built-in default: the model of the only provider with a key',
    withoutKey: 'get the dictation model of their only provider. With keys '
      + 'for several providers, they pick a model themselves.',
  },
  'voice-chat': {
    title: 'Voice chat',
    description: 'The live voice model of a two-way voice chat.',
    builtIn: 'Built-in default: OpenAI, then Google, then xAI',
    withoutKey: 'get the live voice model of the first provider they have a '
      + 'key for. With none, a voice chat uses dictation and read aloud.',
  },
  'read-aloud': {
    title: 'Read aloud',
    description: 'The voice model that reads replies aloud.',
    builtIn: 'Built-in default: the first provider with a key',
    withoutKey: 'get the voice of the first provider they have a key for. '
      + 'With none, the voice of their device reads.',
  },
  'background': {
    title: 'Background work',
    description: 'The model for memory updates when neither the person nor the '
      + 'chat names one, and the first choice for AI requests in artifacts.',
    builtIn: 'Built-in default: a low-cost model of a provider with a key',
    withoutKey: 'get a low-cost model of a provider they have a key for. With '
      + 'none, there is no background work.',
  },
}

export interface DefaultModelInfo {
  name: string
  providerId: string
  providerName: string
  model: LifecycleModel
}

export interface DefaultModelOptionGroup {
  label: string
  options: { id: string, label: string }[]
}

/** Null for a model that is not in the catalog any more. */
export function getDefaultModelInfo(
  task: DefaultModelTask,
  modelId: string,
): DefaultModelInfo | null {
  switch (task) {
    case 'chat':
    case 'background': {
      const { model, provider } = getModel(modelId)

      return model && provider
        ? {
          name: model.name,
          providerId: provider.id,
          providerName: provider.name,
          model,
        }
        : null
    }
    case 'dictation': {
      const entry = findTranscriptionModel(getProviders().providers, modelId)

      return entry
        ? {
          name: entry.model.name,
          providerId: entry.provider,
          providerName: entry.providerName,
          model: entry.model,
        }
        : null
    }
    case 'voice-chat': {
      const model = findVoiceChatModel(modelId)

      return model
        ? {
          name: model.name,
          providerId: model.provider,
          providerName: model.providerName,
          model: {},
        }
        : null
    }
    case 'read-aloud': {
      const model = findReadAloudModel(modelId)

      return model
        ? {
          name: model.name,
          providerId: model.route,
          providerName: model.providerName,
          model: {},
        }
        : null
    }
  }
}

function toGroups(
  options: { provider: string, id: string, label: string }[],
): DefaultModelOptionGroup[] {
  const groups = new Map<string, DefaultModelOptionGroup>()

  for (const { provider, id, label } of options) {
    const group = groups.get(provider) ?? { label: provider, options: [] }

    group.options.push({ id, label })
    groups.set(provider, group)
  }

  return [...groups.values()]
}

/** The models of a voice task by provider, without gateways and legacy ones. */
export function listDefaultVoiceModels(
  task: 'dictation' | 'voice-chat' | 'read-aloud',
): DefaultModelOptionGroup[] {
  if (task === 'dictation') {
    return toGroups(listTranscriptionModels(getProviders().providers)
      .filter(entry => !entry.gateway && !isModelLegacy(entry.model))
      .map(({ id, providerName, model }) => {
        return {
          provider: providerName,
          id,
          label: `${model.name} (${model.price.display})`,
        }
      }))
  }

  if (task === 'voice-chat') {
    return toGroups(VOICE_CHAT_MODELS
      .filter(model => !model.gateway)
      .map(({ id, name, providerName, price }) => {
        return {
          provider: providerName,
          id,
          label: `${name} (${summarizeVoiceChatPrice(price)})`,
        }
      }))
  }

  return toGroups(READ_ALOUD_MODELS
    .filter(canReadByDefault)
    .map((model) => {
      return {
        provider: model.providerName,
        id: model.id,
        label: `${model.name} (${summarizeReadAloudPrice(model)})`,
      }
    }))
}

/** What is wrong, or will be, with the model that an admin picked. */
export function getDefaultModelWarning(
  task: DefaultModelTask,
  modelId: string,
): string | null {
  const info = getDefaultModelInfo(task, modelId)

  if (!info) {
    return `${modelId} is not in the catalog any more, so people get the `
      + 'built-in default. Pick another model.'
  }

  if (isModelLegacy(info.model)) {
    return `${getDeprecationNotice(info.model)} People get the built-in `
      + 'default now.'
  }

  return info.model.retiredAt
    ? `${getRetireNotice(info.model)} From that day people get the built-in `
    + 'default.'
    : null
}

function describeModel(task: DefaultModelTask, value: unknown): string {
  const modelId = readAdminRecord(value)?.modelId

  return typeof modelId === 'string'
    ? getDefaultModelInfo(task, modelId)?.name ?? modelId
    : 'the built-in default'
}

export function describeDefaultModelChange(
  entry: AdminChangeEntry,
): AdminChangeSummary {
  const task = readAdminRecord(entry.after)?.task

  if (!isDefaultModelTask(task)) {
    return describeUnknownAdminChange(entry)
  }

  return {
    title: DEFAULT_MODEL_TASK_TEXTS[task].title,
    details: `From ${describeModel(task, entry.before)} `
      + `to ${describeModel(task, entry.after)}`,
  }
}
