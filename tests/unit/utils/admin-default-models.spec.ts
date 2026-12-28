import type { AdminChangeEntry } from '../../../app/utils/admin-list'
import { describe, expect, it, vi } from 'vitest'
import { providers } from '../../../providers'
import { getProviders } from '#shared/utils/providers'
import {
  describeDefaultModelChange,
  getDefaultModelWarning,
  listDefaultVoiceModels,
} from '../../../app/utils/admin-default-models'
import { isUsableDefaultModel } from '#shared/utils/default-models'

vi.mock('#shared/utils/providers', () => ({
  getProviders: vi.fn(),
}))

function useCatalog(retired: Record<string, string> = {}) {
  vi.mocked(getProviders).mockReturnValue({
    providers: providers.map(provider => ({
      ...provider,
      models: provider.models.map((model) => {
        return { ...model, retiredAt: retired[model.id] }
      }),
    })),
  } as unknown as ReturnType<typeof getProviders>)
}

function toEntry(
  before: unknown,
  after: unknown,
): AdminChangeEntry {
  return {
    action: 'default-model.set', before, after,
  } as unknown as AdminChangeEntry
}

describe('listDefaultVoiceModels', () => {
  it.each(['dictation', 'voice-chat', 'read-aloud'] as const)(
    'lists only %s models that the server takes',
    (task) => {
      useCatalog()

      const ids = listDefaultVoiceModels(task)
        .flatMap(({ options }) => options.map(({ id }) => id))

      expect(ids.length).toBeGreaterThan(1)
      expect(new Set(ids).size).toBe(ids.length)
      expect(ids.filter((id) => {
        return !isUsableDefaultModel(getProviders().providers, task, id)
      })).toEqual([])
    },
  )
})

describe('getDefaultModelWarning', () => {
  it('has none for a model that stays', () => {
    useCatalog()

    expect(getDefaultModelWarning('chat', 'claude-haiku-5-5')).toBeNull()
  })

  it('names the day when a model retires', () => {
    useCatalog({ 'claude-haiku-5-5': '2999-01-15' })

    expect(getDefaultModelWarning('chat', 'claude-haiku-5-5'))
      .toMatch(/2999.+From that day people get the built-in default\./)
  })

  it('says that a retired model is not used', () => {
    useCatalog({ 'claude-haiku-5-5': '2020-01-15' })

    expect(getDefaultModelWarning('chat', 'claude-haiku-5-5'))
      .toContain('People get the built-in default now.')
  })

  it('says that a model left the catalog', () => {
    useCatalog()

    expect(getDefaultModelWarning('read-aloud', 'gone'))
      .toContain('gone is not in the catalog any more')
  })
})

describe('describeDefaultModelChange', () => {
  it('names the task and both models', () => {
    useCatalog()

    expect(describeDefaultModelChange(toEntry(
      { task: 'chat', modelId: null },
      { task: 'chat', modelId: 'claude-haiku-5-5' },
    ))).toEqual({
      title: 'Chat',
      details: 'From the built-in default to Claude Haiku 5.5',
    })
  })
})
