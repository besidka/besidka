import type { CuratedProvider } from './merge'

export default {
  id: 'moonshotai',
  name: 'Moonshot AI',
  models: [
    {
      id: 'kimi-k3.2-flash',
      tools: ['web_search'],
      // Moonshot also accepts `medium`, but @ai-sdk/moonshotai 3.0.111 sends
      // it as `low`, so it is not offered. See docs/providers/moonshotai.md.
      reasoning: {
        mode: 'levels',
        levels: ['low', 'high'],
        cannotDisable: true,
      },
      price: {
        tokens: 1_000_000,
      },
      forProjectMemory: true,
    },
    {
      id: 'kimi-k3.1-pro',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'high'],
        cannotDisable: true,
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'kimi-k3',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'high'],
        cannotDisable: true,
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'kimi-k2.6',
      status: 'deprecated',
      retiredAt: '2026-12-31',
      tools: ['web_search'],
      reasoning: {
        mode: 'toggle',
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'kimi-k2.7-code',
      status: 'deprecated',
      retiredAt: '2026-12-31',
      tools: ['web_search'],
      reasoningAlwaysOn: true,
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'kimi-k2.7-code-highspeed',
      status: 'deprecated',
      retiredAt: '2026-12-31',
      tools: ['web_search'],
      reasoningAlwaysOn: true,
      price: {
        tokens: 1_000_000,
      },
    },
  ],
} satisfies CuratedProvider
