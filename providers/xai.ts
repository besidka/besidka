import type { CuratedProvider } from './merge'

export default {
  id: 'xai',
  name: 'xAI',
  excludedInputModalities: ['pdf'],
  models: [
    {
      id: 'grok-4.20-0309-non-reasoning',
      tools: ['web_search'],
      price: {
        tokens: 1_000_000,
      },
      forProjectMemory: true,
    },
    {
      id: 'grok-4.20-0309-reasoning',
      tools: ['web_search'],
      reasoningAlwaysOn: true,
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'grok-4.20-multi-agent-0309',
      tools: [],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'grok-4.7',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'grok-4.6',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'grok-4.5',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'grok-4.3',
      tools: ['web_search'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
      price: {
        tokens: 1_000_000,
      },
    },
    {
      id: 'grok-build-0.1',
      status: 'deprecated',
      retiredAt: '2026-11-19',
      name: 'Grok Build 0.1',
      description: 'Fast Grok coding model tuned for agentic engineering and iterative edits',
      contextLength: 256_000,
      maxOutputTokens: 256_000,
      releaseDate: '2026-04-16',
      modalities: {
        input: ['text', 'image', 'pdf'],
        output: ['text'],
      },
      toolCall: true,
      tools: ['web_search'],
      reasoningAlwaysOn: true,
      price: {
        tokens: 1_000_000,
        input: 'from $1.00',
        output: 'from $2.00',
      },
    },
    {
      id: 'grok-imagine-image-2.0',
      name: 'Grok Imagine Image 2.0',
      description: 'Image model for prompt-driven generation, editing, and visual design workflows',
      contextLength: 64_000,
      maxOutputTokens: 0,
      releaseDate: '2026-08-07',
      modalities: {
        input: ['text', 'image', 'pdf'],
        output: ['image'],
      },
      price: {
        tokens: 1,
        display: '$0.04 / image',
      },
      tools: [],
      toolCall: false,
      imageGeneration: {
        controllerModel: 'grok-4.20-0309-non-reasoning',
      },
    },
    {
      id: 'grok-imagine-image',
      name: 'Grok Imagine Image',
      description: 'Image model for prompt-driven generation and visual design workflows',
      contextLength: 64_000,
      maxOutputTokens: 0,
      releaseDate: '2026-01-28',
      modalities: {
        input: ['text', 'image', 'pdf'],
        output: ['image'],
      },
      price: {
        tokens: 1,
        display: '$0.02 / image',
      },
      tools: [],
      toolCall: false,
      imageGeneration: {
        controllerModel: 'grok-4.20-0309-non-reasoning',
      },
    },
  ],
  transcriptionModels: [
    {
      id: 'grok-voice-transcribe-2.0',
      name: 'Grok Voice Transcribe 2.0',
      default: true,
      description: 'xAI speech-to-text for dictation. Detects the language '
        + 'by itself and adds punctuation.',
      price: {
        unit: 'minute',
        perMinute: 0.001667,
        display: '$0.0017 / minute',
      },
      languages: {
        coverage: 'broad',
        count: 38,
        autoDetect: true,
        hint: 'single',
      },
      returnsLanguage: true,
      priceSource: 'https://docs.grok.com/developers/model-capabilities/audio/speech-to-text',
      priceCheckedAt: '2026-12-14',
    },
  ],
} satisfies CuratedProvider
