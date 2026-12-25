import type {
  VoiceChatModel,
  VoiceChatVoice,
} from '#shared/types/voice-chat.d'

/**
 * The GPT-Live voices whose presentation OpenAI states. `marin` has none in
 * its table, so it is not offered. No voice is made for Ukrainian; all of
 * them can speak it.
 */
const GPT_LIVE_VOICES: VoiceChatVoice[] = [
  {
    id: 'yomna',
    name: 'Yomna',
    presentation: 'feminine',
    language: 'Arabic',
    region: 'Egyptian',
  },
  {
    id: 'nader',
    name: 'Nader',
    presentation: 'masculine',
    language: 'Arabic',
    region: 'Egyptian',
  },
  {
    id: 'pearl',
    name: 'Pearl',
    presentation: 'feminine',
    language: 'English',
    region: 'Australian',
  },
  {
    id: 'quartz',
    name: 'Quartz',
    presentation: 'feminine',
    language: 'English',
    region: 'Australian',
  },
  {
    id: 'ripple',
    name: 'Ripple',
    presentation: 'masculine',
    language: 'English',
    region: 'Australian',
  },
  {
    id: 'halo',
    name: 'Halo',
    presentation: 'feminine',
    language: 'English',
    region: 'British',
  },
  {
    id: 'vesper',
    name: 'Vesper',
    presentation: 'masculine',
    language: 'English',
    region: 'British',
  },
  {
    id: 'aabha',
    name: 'Aabha',
    presentation: 'feminine',
    language: 'English',
    region: 'Indian',
  },
  {
    id: 'willow',
    name: 'Willow',
    presentation: 'feminine',
    language: 'English',
    region: 'Irish',
  },
  {
    id: 'stone',
    name: 'Stone',
    presentation: 'masculine',
    language: 'English',
    region: 'Irish',
  },
  {
    id: 'gleam',
    name: 'Gleam',
    presentation: 'feminine',
    language: 'English',
    region: 'North American',
  },
  {
    id: 'meridian',
    name: 'Meridian',
    presentation: 'masculine',
    language: 'English',
    region: 'North American',
  },
  {
    id: 'bossa',
    name: 'Bossa',
    presentation: 'feminine',
    language: 'Portuguese',
    region: 'Brazilian',
  },
  {
    id: 'tempo',
    name: 'Tempo',
    presentation: 'masculine',
    language: 'Portuguese',
    region: 'Brazilian',
  },
  {
    id: 'beacon',
    name: 'Beacon',
    presentation: 'masculine',
    language: 'English',
    region: 'Filipino',
  },
  {
    id: 'delta',
    name: 'Delta',
    presentation: 'feminine',
    language: 'English',
    region: 'Southern U.S.',
  },
  {
    id: 'cinder',
    name: 'Cinder',
    presentation: 'masculine',
    language: 'English',
    region: 'Southern U.S.',
  },
  {
    id: 'calandria',
    name: 'Calandria',
    presentation: 'feminine',
    language: 'Spanish',
    region: 'Argentine',
  },
  {
    id: 'compas',
    name: 'Compás',
    presentation: 'masculine',
    language: 'Spanish',
    region: 'Argentine',
  },
  {
    id: 'hornero',
    name: 'Hornero',
    presentation: 'masculine',
    language: 'Spanish',
    region: 'Argentine',
  },
  {
    id: 'luciernaga',
    name: 'Luciérnaga',
    presentation: 'feminine',
    language: 'Spanish',
    region: 'Mexican',
  },
  {
    id: 'destello',
    name: 'Destello',
    presentation: 'masculine',
    language: 'Spanish',
    region: 'Mexican',
  },
  {
    id: 'senda',
    name: 'Senda',
    presentation: 'feminine',
    language: 'Spanish',
    region: 'Spain',
  },
  {
    id: 'lino',
    name: 'Lino',
    presentation: 'masculine',
    language: 'Spanish',
    region: 'Spain',
  },
  {
    id: 'nuri',
    name: 'Nuri',
    presentation: 'feminine',
    language: 'German',
  },
  {
    id: 'juni',
    name: 'Juni',
    presentation: 'feminine',
    language: 'German',
  },
  {
    id: 'flitz',
    name: 'Flitz',
    presentation: 'masculine',
    language: 'German',
  },
  {
    id: 'brise',
    name: 'Brise',
    presentation: 'feminine',
    language: 'French',
  },
  {
    id: 'sillage',
    name: 'Sillage',
    presentation: 'masculine',
    language: 'French',
  },
  {
    id: 'nira',
    name: 'Nira',
    presentation: 'feminine',
    language: 'Hindi',
  },
  {
    id: 'harema',
    name: 'Harema',
    presentation: 'feminine',
    language: 'Japanese',
  },
  {
    id: 'shida',
    name: 'Shida',
    presentation: 'masculine',
    language: 'Japanese',
  },
  {
    id: 'noeul',
    name: 'Noeul',
    presentation: 'feminine',
    language: 'Korean',
  },
  {
    id: 'sandeul',
    name: 'Sandeul',
    presentation: 'masculine',
    language: 'Korean',
  },
  {
    id: 'bailin',
    name: 'Bailin',
    presentation: 'feminine',
    language: 'Mandarin Chinese',
  },
  {
    id: 'tanyang',
    name: 'Tanyang',
    presentation: 'masculine',
    language: 'Mandarin Chinese',
  },
  {
    id: 'yaz',
    name: 'Yaz',
    presentation: 'feminine',
    language: 'Turkish',
  },
  {
    id: 'orkun',
    name: 'Orkun',
    presentation: 'masculine',
    language: 'Turkish',
  },
]

/**
 * Two-way voice models, curated by hand like the voice input catalog: the
 * providers list neither prices nor voices in a machine-readable form. This
 * file stays out of `providers/*.ts`, because that catalog is inlined into
 * the runtime config of every page.
 */
export const VOICE_CHAT_MODELS: VoiceChatModel[] = [
  {
    id: 'gpt-live-1.2',
    provider: 'openai',
    providerName: 'OpenAI',
    name: 'GPT-Live 1.2',
    description: 'Natural two-way conversation. Your chat model answers the '
      + 'questions.',
    default: true,
    price: {
      unit: 'minute',
      activePerMinute: 0.05,
      standbyPerMinute: 0.02,
      minimumActiveSeconds: 15,
    },
    priceSource: 'https://developers.openai.com/api/docs/pricing',
    priceCheckedAt: '2026-12-24',
    voices: GPT_LIVE_VOICES,
    voicesSource: 'https://developers.openai.com/api/docs/guides/live-conversations',
    defaultVoices: {
      feminine: 'gleam',
      masculine: 'meridian',
    },
  },
]
