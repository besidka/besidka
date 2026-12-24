import type { CuratedProvider } from './merge'

export default {
  id: 'google',
  name: 'Google AI Studio',
  models: [
    {
      id: 'deep-research-max-preview-04-2026',
      name: 'Gemini Deep Research Max',
      description: 'Autonomous agent for exhaustive, cross-checked web research and cited reports on deep or high-stakes topics, for $3–7 per task',
      price: {
        tokens: 1_000_000,
        input: '$3–7 / task',
        output: '',
      },
      tools: [],
      research: {
        tier: 'thorough',
        assistModel: 'gemini-3.5-flash-lite',
        costEstimate: '$3–7 / task',
        timeEstimate: 'up to 60 min',
      },
    },
    {
      id: 'deep-research-preview-04-2026',
      name: 'Gemini Deep Research',
      description: 'Autonomous agent that browses the web, cross-checks sources, and writes a cited research report for $1–3 per task',
      price: {
        tokens: 1_000_000,
        input: '$1–3 / task',
        output: '',
      },
      tools: [],
      research: {
        tier: 'quick',
        assistModel: 'gemini-3.5-flash-lite',
        costEstimate: '$1–3 / task',
        timeEstimate: 'under 20 min',
      },
    },
    {
      id: 'gemini-4-carbon',
      price: {
        tokens: 1_000_000,
      },
      pinnedCostChanges: [
        { from: '2027-01-12', cacheWrite: 5 },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'gemini-4-neon',
      price: {
        tokens: 1_000_000,
      },
      pinnedCostChanges: [
        { from: '2027-01-12', cacheWrite: 3.75 },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'gemini-helium',
      price: {
        tokens: 1_000_000,
      },
      pinnedCostChanges: [
        { from: '2027-01-12', cacheWrite: 1.875 },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'gemini-4-hydrogen',
      price: {
        tokens: 1_000_000,
      },
      pinnedCostChanges: [
        { from: '2027-01-12', cacheWrite: 1.875 },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'gemini-4-argon',
      status: 'deprecated',
      replacedBy: 'gemini-4-carbon',
      price: {
        tokens: 1_000_000,
      },
      pinnedCost: { input: 4, output: 20, cacheRead: 0.2 },
      pinnedCostChanges: [
        { from: '2027-01-12', cacheWrite: 5 },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'gemini-3.8-flash',
      price: {
        tokens: 1_000_000,
      },
      pinnedCost: {
        input: 0.75,
        output: 3.75,
        cacheRead: 0.075,
      },
      pinnedCostChanges: [
        {
          from: '2027-01-01',
          input: 1.5,
          output: 7.5,
          cacheRead: 0.15,
        },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'gemini-3.7-flash',
      status: 'deprecated',
      replacedBy: 'gemini-3.8-flash',
      price: {
        tokens: 1_000_000,
      },
      pinnedCost: {
        input: 0.75,
        output: 3.75,
        cacheRead: 0.075,
      },
      pinnedCostChanges: [
        {
          from: '2027-01-01',
          input: 1.5,
          output: 7.5,
          cacheRead: 0.15,
        },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'gemini-3.6-flash',
      price: {
        tokens: 1_000_000,
      },
      pinnedCost: {
        input: 0.75,
        output: 3.75,
        cacheRead: 0.075,
      },
      pinnedCostChanges: [
        {
          from: '2027-01-01',
          input: 1.5,
          output: 7.5,
          cacheRead: 0.15,
        },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'gemini-3.5-flash',
      status: 'deprecated',
      replacedBy: 'gemini-3.6-flash',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'gemini-3.5-flash-lite',
      default: true,
      price: {
        tokens: 1_000_000,
      },
      pinnedCost: { input: 0.3, output: 2.5 },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
      forProjectMemory: true,
    },
    {
      id: 'gemini-3.1-pro-preview',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'gemini-3.1-flash-lite',
      status: 'active',
      retiredAt: '2027-05-07',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'gemini-3-pro-preview',
      name: 'Gemini 3 Pro Preview',
      description:
        'Preview Gemini flagship for complex reasoning, coding, and rich multimodal prompts',
      contextLength: 1_048_576,
      maxOutputTokens: 65_536,
      releaseDate: '2025-11-18',
      status: 'deprecated',
      retiredAt: '2026-03-09',
      price: {
        tokens: 1_000_000,
        input: 'from $2.00',
        output: 'from $12.00',
      },
      modalities: {
        input: ['text', 'image', 'video', 'audio', 'pdf'],
        output: ['text'],
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      toolCall: true,
      reasoning: {
        mode: 'levels',
        levels: ['low', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'gemini-3-flash-preview',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      },
    },
    {
      id: 'gemini-2.5-pro',
      status: 'deprecated',
      replacedBy: 'gemini-3.8-flash',
      price: {
        tokens: 1_000_000,
      },
      pinnedCost: {
        input: 0.75,
        output: 3.75,
        cacheRead: 0.075,
      },
      pinnedCostChanges: [
        {
          from: '2027-01-01',
          input: 1.5,
          output: 7.5,
          cacheRead: 0.15,
        },
      ],
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    },
    {
      id: 'gemini-2.5-flash',
      status: 'deprecated',
      replacedBy: 'gemini-3.5-flash-lite',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'gemini-2.5-flash-lite',
      price: {
        tokens: 1_000_000,
      },
      tools: ['web_search', 'image_generation', 'code_execution'],
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'gemini-3.1-flash-image',
      status: 'active',
      price: {
        tokens: 1,
        display: '$0.067 / 1K image, plus input',
      },
      pinnedCost: { input: 0.5, output: 60 },
      tools: [],
      imageGeneration: {
        controllerModel: 'gemini-3.5-flash-lite',
      },
    },
    {
      id: 'gemini-3.1-flash-lite-image',
      price: {
        tokens: 1,
        display: '$0.0336 / 1K image, plus input',
      },
      pinnedCost: { input: 0.25, output: 30 },
      tools: [],
      imageGeneration: {
        controllerModel: 'gemini-3.5-flash-lite',
      },
    },
    {
      id: 'gemini-3-pro-image',
      price: {
        tokens: 1,
        display: '$0.134 / 1K or 2K image, plus input',
      },
      pinnedCost: { input: 2, output: 120 },
      tools: [],
      imageGeneration: {
        controllerModel: 'gemini-3.5-flash-lite',
      },
    },
    {
      id: 'gemini-2.5-flash-image',
      status: 'active',
      retiredAt: '2027-03-15',
      price: {
        tokens: 1,
        display: '$0.039 / 1K image, plus input',
      },
      pinnedCost: { input: 0.3, output: 30, cacheRead: 0.075 },
      tools: [],
      imageGeneration: {
        controllerModel: 'gemini-3.5-flash-lite',
      },
    },
  ],
  transcriptionModels: [
    {
      id: 'gemini-transcribe-1',
      name: 'Gemini Transcribe 1',
      default: true,
      description: 'Google speech-to-text for dictation. Detects 93 languages '
        + 'and switches between them within one phrase.',
      releaseDate: '2026-12-10',
      price: {
        unit: 'tokens',
        audioInputPerMillion: 1.25,
        textOutputPerMillion: 7.5,
        audioTokensPerSecond: 25,
        estimatedPerMinute: 0.0032,
        display: '~$0.0032 / minute',
      },
      languages: {
        coverage: 'broad',
        count: 93,
        autoDetect: true,
        hint: 'multiple',
      },
      returnsLanguage: false,
      dataNote: 'On a free Gemini API key, Google may use your recording to '
        + 'improve its products, and people may review it.',
      priceSource: 'https://ai.google.dev/gemini-api/docs/pricing',
      priceCheckedAt: '2026-12-14',
    },
    {
      id: 'gemini-3.5-transcribe',
      name: 'Gemini 3.5 Transcribe',
      description: 'The previous Google speech-to-text generation. Detects '
        + '85 languages and costs more than Gemini Transcribe 1.',
      price: {
        unit: 'tokens',
        audioInputPerMillion: 2,
        textOutputPerMillion: 12,
        audioTokensPerSecond: 25,
        estimatedPerMinute: 0.005,
        display: '~$0.005 / minute',
      },
      languages: {
        coverage: 'broad',
        count: 85,
        autoDetect: true,
        hint: 'multiple',
      },
      returnsLanguage: false,
      dataNote: 'On a free Gemini API key, Google may use your recording to '
        + 'improve its products, and people may review it.',
      priceSource: 'https://ai.google.dev/gemini-api/docs/pricing',
      priceCheckedAt: '2026-12-14',
    },
  ],
} satisfies CuratedProvider
