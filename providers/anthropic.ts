import type { CuratedProvider } from './merge'

export default {
  id: 'anthropic',
  name: 'Anthropic',
  models: [
    {
      id: 'claude-fable-5-2',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'claude-opus-5-6',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'claude-opus-5-5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'claude-sonnet-5-6',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'claude-sonnet-5-5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-haiku-5-5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
      forProjectMemory: true,
    },
    {
      id: 'claude-opus-5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-sonnet-5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-opus-4-8',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-opus-4-7',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-opus-4-6',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-sonnet-4-6',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-opus-4-5',
      status: 'active',
      retiredAt: '2027-01-22',
      name: 'Claude Opus 4.5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-sonnet-4-5',
      status: 'deprecated',
      retiredAt: '2026-11-30',
      name: 'Claude Sonnet 4.5',
      description: 'Balanced Claude model for coding, analysis, agent workflows, and cost control',
      contextLength: 200_000,
      maxOutputTokens: 64_000,
      releaseDate: '2025-09-29',
      modalities: {
        input: ['text', 'image', 'pdf'],
        output: ['text'],
      },
      toolCall: true,
      price: {
        tokens: 1_000_000,
        input: '$3.00',
        output: '$15.00',
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'claude-haiku-4-5',
      name: 'Claude Haiku 4.5',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
  ],
} satisfies CuratedProvider
