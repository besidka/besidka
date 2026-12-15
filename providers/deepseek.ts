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
  transcriptionModels: [
    {
      id: 'deepseek-asr',
      name: 'DeepSeek Speech to Text',
      default: true,
      description: 'DeepSeek speech-to-text for dictation, run in China. '
        + 'Detects the language by itself and takes no language hint. '
        + 'Priced at the list rate; DeepSeek bills half during its '
        + 'limited-time offer.',
      price: {
        unit: 'minute',
        perMinute: 0.001933,
        display: '$0.0019 / minute',
      },
      languages: {
        coverage: 'listed',
        codes: [
          'zh',
          'yue',
          'en',
          'ja',
          'ko',
          'de',
          'fr',
          'es',
          'pt',
          'it',
          'ru',
          'ar',
          'hi',
          'id',
          'vi',
          'th',
          'tr',
          'ms',
          'fil',
          'pl',
          'hu',
        ],
        autoDetect: true,
        hint: 'none',
      },
      returnsLanguage: false,
      priceSource: 'https://api-docs.deepseek.com/guides/asr/',
      priceCheckedAt: '2026-12-14',
    },
  ],
} satisfies CuratedProvider
