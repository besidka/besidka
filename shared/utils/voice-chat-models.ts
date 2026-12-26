import type {
  VoiceChatModel,
  VoiceChatVoice,
} from '#shared/types/voice-chat.d'

const GPT_LIVE_VOICES_SOURCE
  = 'https://developers.openai.com/api/docs/guides/live-conversations'

const GPT_LIVE_VOICES_NOTE
  = 'Every voice speaks other languages too, with its own accent.'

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
 * The Gemini Live voices. The API states the gender of each one, and it does
 * not list `pulcherrima`, which the docs name. The last two are made for
 * Ukrainian.
 */
export const GEMINI_LIVE_VOICES: VoiceChatVoice[] = [
  {
    id: 'achernar',
    name: 'Achernar',
    presentation: 'feminine',
    style: 'Soft',
  },
  {
    id: 'aoede',
    name: 'Aoede',
    presentation: 'feminine',
    style: 'Breezy',
  },
  {
    id: 'autonoe',
    name: 'Autonoe',
    presentation: 'feminine',
    style: 'Bright',
  },
  {
    id: 'callirrhoe',
    name: 'Callirrhoe',
    presentation: 'feminine',
    style: 'Easy-going',
  },
  {
    id: 'despina',
    name: 'Despina',
    presentation: 'feminine',
    style: 'Smooth',
  },
  {
    id: 'erinome',
    name: 'Erinome',
    presentation: 'feminine',
    style: 'Clear',
  },
  {
    id: 'gacrux',
    name: 'Gacrux',
    presentation: 'feminine',
    style: 'Mature',
  },
  {
    id: 'kore',
    name: 'Kore',
    presentation: 'feminine',
    style: 'Firm',
  },
  {
    id: 'laomedeia',
    name: 'Laomedeia',
    presentation: 'feminine',
    style: 'Upbeat',
  },
  {
    id: 'leda',
    name: 'Leda',
    presentation: 'feminine',
    style: 'Youthful',
  },
  {
    id: 'sulafat',
    name: 'Sulafat',
    presentation: 'feminine',
    style: 'Warm',
  },
  {
    id: 'vindemiatrix',
    name: 'Vindemiatrix',
    presentation: 'feminine',
    style: 'Gentle',
  },
  {
    id: 'zephyr',
    name: 'Zephyr',
    presentation: 'feminine',
    style: 'Bright',
  },
  {
    id: 'achird',
    name: 'Achird',
    presentation: 'masculine',
    style: 'Friendly',
  },
  {
    id: 'algenib',
    name: 'Algenib',
    presentation: 'masculine',
    style: 'Gravelly',
  },
  {
    id: 'algieba',
    name: 'Algieba',
    presentation: 'masculine',
    style: 'Smooth',
  },
  {
    id: 'alnilam',
    name: 'Alnilam',
    presentation: 'masculine',
    style: 'Firm',
  },
  {
    id: 'charon',
    name: 'Charon',
    presentation: 'masculine',
    style: 'Informative',
  },
  {
    id: 'enceladus',
    name: 'Enceladus',
    presentation: 'masculine',
    style: 'Breathy',
  },
  {
    id: 'fenrir',
    name: 'Fenrir',
    presentation: 'masculine',
    style: 'Excitable',
  },
  {
    id: 'iapetus',
    name: 'Iapetus',
    presentation: 'masculine',
    style: 'Clear',
  },
  {
    id: 'orus',
    name: 'Orus',
    presentation: 'masculine',
    style: 'Firm',
  },
  {
    id: 'puck',
    name: 'Puck',
    presentation: 'masculine',
    style: 'Upbeat',
  },
  {
    id: 'rasalgethi',
    name: 'Rasalgethi',
    presentation: 'masculine',
    style: 'Informative',
  },
  {
    id: 'sadachbia',
    name: 'Sadachbia',
    presentation: 'masculine',
    style: 'Lively',
  },
  {
    id: 'sadaltager',
    name: 'Sadaltager',
    presentation: 'masculine',
    style: 'Knowledgeable',
  },
  {
    id: 'schedar',
    name: 'Schedar',
    presentation: 'masculine',
    style: 'Even',
  },
  {
    id: 'umbriel',
    name: 'Umbriel',
    presentation: 'masculine',
    style: 'Easy-going',
  },
  {
    id: 'zubenelgenubi',
    name: 'Zubenelgenubi',
    presentation: 'masculine',
    style: 'Casual',
  },
  {
    id: 'uk-ua-advisor-1',
    name: 'Authoritative Advisor 1',
    presentation: 'feminine',
    language: 'Ukrainian',
  },
  {
    id: 'uk-ua-advisor-2',
    name: 'Authoritative Advisor 2',
    presentation: 'masculine',
    language: 'Ukrainian',
  },
]

/**
 * The Grok voices with the gender that the voice list of xAI's API states.
 * xAI calls all of them multilingual.
 */
export const GROK_VOICE_VOICES: VoiceChatVoice[] = [
  { id: 'altair', name: 'Altair', presentation: 'masculine' },
  { id: 'ara', name: 'Ara', presentation: 'feminine' },
  { id: 'atlas', name: 'Atlas', presentation: 'masculine' },
  { id: 'aurora', name: 'Aurora', presentation: 'feminine' },
  { id: 'carina', name: 'Carina', presentation: 'feminine' },
  { id: 'castor', name: 'Castor', presentation: 'masculine' },
  { id: 'celeste', name: 'Celeste', presentation: 'feminine' },
  { id: 'cosmo', name: 'Cosmo', presentation: 'masculine' },
  { id: 'eve', name: 'Eve', presentation: 'feminine' },
  { id: 'helios', name: 'Helios', presentation: 'masculine' },
  { id: 'helix', name: 'Helix', presentation: 'masculine' },
  { id: 'iris', name: 'Iris', presentation: 'feminine' },
  { id: 'kepler', name: 'Kepler', presentation: 'masculine' },
  { id: 'leo', name: 'Leo', presentation: 'masculine' },
  { id: 'liora', name: 'Liora', presentation: 'feminine' },
  { id: 'lumen', name: 'Lumen', presentation: 'masculine' },
  { id: 'luna', name: 'Luna', presentation: 'feminine' },
  { id: 'lux', name: 'Lux', presentation: 'masculine' },
  { id: 'naksh', name: 'Naksh', presentation: 'masculine' },
  { id: 'orion', name: 'Orion', presentation: 'masculine' },
  { id: 'perseus', name: 'Perseus', presentation: 'masculine' },
  { id: 'rex', name: 'Rex', presentation: 'masculine' },
  { id: 'rigel', name: 'Rigel', presentation: 'masculine' },
  { id: 'sal', name: 'Sal', presentation: 'masculine' },
  { id: 'sirius', name: 'Sirius', presentation: 'masculine' },
  { id: 'ursa', name: 'Ursa', presentation: 'feminine' },
  { id: 'zagan', name: 'Zagan', presentation: 'masculine' },
  { id: 'zenith', name: 'Zenith', presentation: 'masculine' },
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
    apiId: 'gpt-live-1.2',
    provider: 'openai',
    providerName: 'OpenAI',
    transport: 'webrtc',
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
    voicesSource: GPT_LIVE_VOICES_SOURCE,
    samplesFolder: 'gpt-live-1.2',
    voicesNote: GPT_LIVE_VOICES_NOTE,
    defaultVoices: {
      feminine: 'gleam',
      masculine: 'meridian',
    },
  },
  {
    id: 'gemini-live-1',
    apiId: 'gemini-live-1',
    provider: 'google',
    providerName: 'Google',
    transport: 'webrtc',
    name: 'Gemini Live 1',
    description: 'Two-way conversation with voices for many languages. Your '
      + 'chat model answers the questions.',
    default: true,
    price: {
      unit: 'token',
      inputAudio: 3,
      cachedInputAudio: 0.15,
      outputAudio: 12,
      inputText: 0.75,
      cachedInputText: 0.0375,
      outputText: 4.5,
      typicalPerMinute: { from: 0.03, to: 0.08 },
    },
    priceSource: 'https://ai.google.dev/gemini-api/docs/pricing',
    priceCheckedAt: '2026-12-25',
    voices: GEMINI_LIVE_VOICES,
    voicesSource: 'https://ai.google.dev/gemini-api/docs/live',
    samplesFolder: 'gemini-live-1',
    voicesNote: 'Every voice speaks many languages.',
    dataNote: 'On a free Gemini API key, Google may use your voice to '
      + 'improve its products, and people may review it.',
    defaultVoices: {
      feminine: 'kore',
      masculine: 'puck',
    },
  },
  {
    id: 'grok-voice-3.0',
    apiId: 'grok-voice-3.0',
    provider: 'xai',
    providerName: 'xAI',
    transport: 'websocket',
    name: 'Grok Voice 3.0',
    description: 'Two-way conversation that reads the answers of your chat '
      + 'model word for word.',
    default: true,
    price: {
      unit: 'minute',
      activePerMinute: 0.08,
      standbyPerMinute: 0.08,
      minimumActiveSeconds: 0,
      perTextInput: 0.004,
    },
    priceSource: 'https://docs.x.ai/developers/pricing',
    priceCheckedAt: '2026-12-25',
    voices: GROK_VOICE_VOICES,
    voicesSource: 'https://docs.x.ai/developers/model-capabilities/audio/text-to-speech',
    samplesFolder: 'grok-voice-3.0',
    voicesNote: 'Every voice speaks many languages.',
    defaultVoices: {
      feminine: 'eve',
      masculine: 'leo',
    },
  },
  {
    id: 'vercel:openai/gpt-live-1.2',
    apiId: 'openai/gpt-live-1.2',
    provider: 'openai',
    gateway: 'vercel',
    providerName: 'Vercel AI Gateway',
    transport: 'websocket',
    name: 'GPT-Live 1.2',
    description: 'OpenAI\'s two-way voice model on your Vercel AI Gateway '
      + 'account.',
    price: {
      unit: 'minute',
      activePerMinute: 0.05,
      standbyPerMinute: 0.05,
      minimumActiveSeconds: 0,
    },
    priceSource: 'https://vercel.com/docs/ai-gateway/modalities/realtime/gpt-live',
    priceCheckedAt: '2026-12-25',
    voices: GPT_LIVE_VOICES,
    voicesSource: GPT_LIVE_VOICES_SOURCE,
    samplesFolder: 'gpt-live-1.2',
    voicesNote: GPT_LIVE_VOICES_NOTE,
    defaultVoices: {
      feminine: 'gleam',
      masculine: 'meridian',
    },
  },
]
