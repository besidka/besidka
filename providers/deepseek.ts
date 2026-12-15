import type { CuratedProvider } from './merge'

export default {
  id: 'deepseek',
  name: 'DeepSeek',
  models: [
    {
      id: 'deepseek-flash',
      name: 'DeepSeek V4.1 Flash',
      description: 'Fast, low-cost DeepSeek model for reasoning, coding, '
        + 'agent tasks, and image understanding',
      releaseDate: '2026-09-10',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'high'],
      },
      price: {
        tokens: 1_000_000,
      },
      forProjectMemory: true,
    },
    {
      id: 'deepseek-v4-pro',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'high'],
      },
      price: {
        tokens: 1_000_000,
      },
    },
  ],
} satisfies CuratedProvider
