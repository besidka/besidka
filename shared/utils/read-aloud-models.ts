import type {
  ReadAloudModel,
  ReadAloudPrice,
  ReadAloudPricePeriod,
  ReadAloudVoice,
} from '#shared/types/read-aloud.d'
import {
  GEMINI_LIVE_VOICES,
  GROK_VOICE_VOICES,
} from '#shared/utils/voice-chat-models'

/**
 * The Gemini voices for all languages. The speech API writes their names with
 * a capital letter, unlike the live API. The Ukrainian advisor voices exist
 * only in the live API.
 */
const GEMINI_SPEECH_VOICES: ReadAloudVoice[] = GEMINI_LIVE_VOICES
  .filter(voice => !voice.language)
  .map(voice => ({
    id: voice.name,
    name: voice.name,
    presentation: voice.presentation,
    style: voice.style,
  }))

const GROK_SPEECH_VOICES: ReadAloudVoice[] = GROK_VOICE_VOICES.map(voice => ({
  id: voice.id,
  name: voice.name,
  presentation: voice.presentation,
}))

/** The gateways document only these five Grok voices. */
const GROK_GATEWAY_VOICE_IDS = ['ara', 'eve', 'leo', 'rex', 'sal']

const GROK_GATEWAY_VOICES = GROK_SPEECH_VOICES.filter((voice) => {
  return GROK_GATEWAY_VOICE_IDS.includes(voice.id)
})

/** OpenAI does not say whether a voice is female or male. */
const OPENAI_SPEECH_VOICES: ReadAloudVoice[] = [
  'marin',
  'cedar',
  'alloy',
  'ash',
  'ballad',
  'coral',
  'echo',
  'sage',
  'shimmer',
  'verse',
].map(id => ({
  id,
  name: `${id[0]!.toUpperCase()}${id.slice(1)}`,
  presentation: null,
}))

const DEEPSEEK_SPEECH_VOICES: ReadAloudVoice[] = [
  { id: 'stella', name: 'Stella', presentation: 'feminine' },
  { id: 'tide', name: 'Tide', presentation: 'masculine' },
]

/** The voices of `qwen3-tts-flash` for general reading, not for characters. */
const QWEN_SPEECH_VOICES: ReadAloudVoice[] = [
  { id: 'Cherry', name: 'Cherry', presentation: 'feminine', style: 'Cheerful' },
  { id: 'Serena', name: 'Serena', presentation: 'feminine', style: 'Gentle' },
  { id: 'Jennifer', name: 'Jennifer', presentation: 'feminine', style: 'Cinematic, American English' },
  { id: 'Katerina', name: 'Katerina', presentation: 'feminine', style: 'Mature' },
  { id: 'Maia', name: 'Maia', presentation: 'feminine', style: 'Tender' },
  { id: 'Mia', name: 'Mia', presentation: 'feminine', style: 'Soft' },
  { id: 'Seren', name: 'Seren', presentation: 'feminine', style: 'Soothing' },
  { id: 'Ethan', name: 'Ethan', presentation: 'masculine', style: 'Sunny' },
  { id: 'Aiden', name: 'Aiden', presentation: 'masculine', style: 'American English' },
  { id: 'Moon', name: 'Moon', presentation: 'masculine', style: 'Free-spirited' },
  { id: 'Kai', name: 'Kai', presentation: 'masculine', style: 'Relaxing' },
  { id: 'Neil', name: 'Neil', presentation: 'masculine', style: 'News anchor' },
  { id: 'Ryan', name: 'Ryan', presentation: 'masculine', style: 'Dramatic' },
  { id: 'Eldric Sage', name: 'Eldric Sage', presentation: 'masculine', style: 'Wise' },
]

/**
 * The ready voices of ElevenLabs, with the gender its voice list states.
 * `River` is neutral there, so it is not offered. OpenRouter takes the name
 * in lower case in place of the id.
 */
const ELEVENLABS_SPEECH_VOICES: ReadAloudVoice[] = [
  {
    id: 'EXAVITQu4vr4xnSDxMaL',
    name: 'Sarah',
    presentation: 'feminine',
    language: 'American English',
    style: 'Reassuring',
  },
  {
    id: 'FGY2WhTYpPnrIDTdsKH5',
    name: 'Laura',
    presentation: 'feminine',
    language: 'American English',
    style: 'Enthusiastic',
  },
  {
    id: 'Xb7hH8MSUJpSbSDYk0k2',
    name: 'Alice',
    presentation: 'feminine',
    language: 'British English',
    style: 'Clear',
  },
  {
    id: 'XrExE9yKIg1WjnnlVkGX',
    name: 'Matilda',
    presentation: 'feminine',
    language: 'American English',
    style: 'Professional',
  },
  {
    id: 'cgSgspJ2msm6clMCkdW9',
    name: 'Jessica',
    presentation: 'feminine',
    language: 'American English',
    style: 'Playful',
  },
  {
    id: 'hpp4J3VqNfWAUOO0d1Us',
    name: 'Bella',
    presentation: 'feminine',
    language: 'American English',
    style: 'Warm',
  },
  {
    id: 'pFZP5JQG7iQjIQuC4Bku',
    name: 'Lily',
    presentation: 'feminine',
    language: 'British English',
    style: 'Velvety',
  },
  {
    id: 'CwhRBWXzGAHq8TQ4Fs17',
    name: 'Roger',
    presentation: 'masculine',
    language: 'American English',
    style: 'Laid-back',
  },
  {
    id: 'IKne3meq5aSn9XLyUdCD',
    name: 'Charlie',
    presentation: 'masculine',
    language: 'Australian English',
    style: 'Deep',
  },
  {
    id: 'JBFqnCBsd6RMkjVDRZzb',
    name: 'George',
    presentation: 'masculine',
    language: 'British English',
    style: 'Warm',
  },
  {
    id: 'N2lVS1w4EtoT3dr4eOWO',
    name: 'Callum',
    presentation: 'masculine',
    language: 'American English',
    style: 'Husky',
  },
  {
    id: 'SOYHLrjzK2X1ezoPC6cr',
    name: 'Harry',
    presentation: 'masculine',
    language: 'American English',
    style: 'Fierce',
  },
  {
    id: 'TX3LPaxmHKxFdv7VOQHJ',
    name: 'Liam',
    presentation: 'masculine',
    language: 'American English',
    style: 'Energetic',
  },
  {
    id: 'bIHbv24MWmeRgasZH58o',
    name: 'Will',
    presentation: 'masculine',
    language: 'American English',
    style: 'Relaxed',
  },
  {
    id: 'cjVigY5qzO86Huf0OWal',
    name: 'Eric',
    presentation: 'masculine',
    language: 'American English',
    style: 'Smooth',
  },
  {
    id: 'iP95p4xoKVk53GoZ742B',
    name: 'Chris',
    presentation: 'masculine',
    language: 'American English',
    style: 'Down-to-earth',
  },
  {
    id: 'nPczCjzI2devNBz1zQrb',
    name: 'Brian',
    presentation: 'masculine',
    language: 'American English',
    style: 'Resonant',
  },
  {
    id: 'onwK4e9ZLuTAKqWW03F9',
    name: 'Daniel',
    presentation: 'masculine',
    language: 'British English',
    style: 'Steady',
  },
  {
    id: 'pNInz6obpgDQGcFmaJgB',
    name: 'Adam',
    presentation: 'masculine',
    language: 'American English',
    style: 'Firm',
  },
  {
    id: 'pqHfZKP75CvOlQylNhV4',
    name: 'Bill',
    presentation: 'masculine',
    language: 'American English',
    style: 'Wise',
  },
]

const GEMINI_VOICES_NOTE = 'Every voice speaks many languages, with '
  + 'Ukrainian among them.'

const GEMINI_PRICE_SOURCE = 'https://ai.google.dev/gemini-api/docs/pricing'

const GEMINI_FLASH_LITE_PRICE: ReadAloudPrice = {
  unit: 'token',
  inputText: 0.5,
  outputAudio: 6,
  audioTokensPerSecond: 25,
}

/** Google announced the end of the introductory price. */
const GEMINI_FLASH_LITE_LATER_PRICES: ReadAloudPricePeriod[] = [{
  from: '2027-01-01',
  price: { ...GEMINI_FLASH_LITE_PRICE, inputText: 1, outputAudio: 12 },
}]

const GEMINI_FLASH_PRICE: ReadAloudPrice = {
  unit: 'token',
  inputText: 0.5,
  outputAudio: 9,
  audioTokensPerSecond: 25,
}

const GEMINI_FLASH_LATER_PRICES: ReadAloudPricePeriod[] = [{
  from: '2027-01-01',
  price: { ...GEMINI_FLASH_PRICE, inputText: 1, outputAudio: 18 },
}]

const GEMINI_DATA_NOTE = 'On a free Gemini API key, Google may use the text '
  + 'to improve its products, and people may review it.'

const GROK_LANGUAGES_NOTE = 'Every voice speaks many languages. xAI does not '
  + 'list Ukrainian, so it can sound less natural.'

const GEMINI_DEFAULT_VOICES = ['Kore', 'Puck']

const GROK_DEFAULT_VOICES = ['eve', 'leo']

const ELEVENLABS_DEFAULT_VOICES = [
  'EXAVITQu4vr4xnSDxMaL',
  'JBFqnCBsd6RMkjVDRZzb',
]

const CHECKED_AT = '2026-12-26'

/**
 * Text to speech models for "Read aloud" (BES-704), curated by hand like the
 * voice chat catalog. The first default model whose provider key the user
 * has reads a reply; a gateway model reads only when the user picked it.
 *
 * Never add OpenAI `tts-1`, `tts-1-hd` or `gpt-4o-mini-tts`: they shut down
 * on 2027-01-06.
 */
export const READ_ALOUD_MODELS: ReadAloudModel[] = [
  {
    id: 'gemini-3.8-flash-lite-tts',
    apiId: 'gemini-3.8-flash-lite-tts',
    route: 'google',
    providerName: 'Google',
    vendorName: 'Google',
    name: 'Gemini 3.8 Flash-Lite TTS',
    description: 'Fast speech in more than 100 languages.',
    default: true,
    price: GEMINI_FLASH_LITE_PRICE,
    laterPrices: GEMINI_FLASH_LITE_LATER_PRICES,
    priceSource: GEMINI_PRICE_SOURCE,
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'gemini',
    voices: GEMINI_SPEECH_VOICES,
    defaultVoiceIds: GEMINI_DEFAULT_VOICES,
    languagesNote: GEMINI_VOICES_NOTE,
    dataNote: GEMINI_DATA_NOTE,
  },
  {
    id: 'gemini-3.8-flash-tts',
    apiId: 'gemini-3.8-flash-tts',
    route: 'google',
    providerName: 'Google',
    vendorName: 'Google',
    name: 'Gemini 3.8 Flash TTS',
    description: 'More expressive speech in more than 130 languages.',
    price: GEMINI_FLASH_PRICE,
    laterPrices: GEMINI_FLASH_LATER_PRICES,
    priceSource: GEMINI_PRICE_SOURCE,
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'gemini',
    voices: GEMINI_SPEECH_VOICES,
    defaultVoiceIds: GEMINI_DEFAULT_VOICES,
    languagesNote: GEMINI_VOICES_NOTE,
    dataNote: GEMINI_DATA_NOTE,
  },
  {
    id: 'gpt-realtime-2.1-mini',
    apiId: 'gpt-realtime-2.1-mini',
    route: 'openai',
    providerName: 'OpenAI',
    vendorName: 'OpenAI',
    name: 'GPT-Realtime 2.1 mini',
    description: 'Natural speech in many languages.',
    default: true,
    price: {
      unit: 'token',
      inputText: 0.6,
      outputAudio: 20,
      audioTokensPerSecond: 20,
    },
    priceSource: 'https://developers.openai.com/api/docs/pricing',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'openai',
    voices: OPENAI_SPEECH_VOICES,
    defaultVoiceIds: ['marin'],
    languagesNote: 'Every voice speaks many languages. This model can change '
      + 'a word when it reads.',
  },
  {
    id: 'grok-tts',
    apiId: 'grok-tts',
    route: 'xai',
    providerName: 'xAI',
    vendorName: 'xAI',
    name: 'Grok TTS',
    description: 'Expressive speech with 28 voices.',
    default: true,
    price: { unit: 'character', perMillion: 15 },
    priceSource: 'https://docs.x.ai/developers/pricing',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'grok',
    voices: GROK_SPEECH_VOICES,
    defaultVoiceIds: GROK_DEFAULT_VOICES,
    languagesNote: GROK_LANGUAGES_NOTE,
  },
  {
    id: 'qwen3-tts-flash',
    apiId: 'qwen3-tts-flash',
    route: 'qwen',
    providerName: 'Qwen',
    vendorName: 'Qwen',
    name: 'Qwen3 TTS Flash',
    description: 'Fast speech in 10 languages.',
    price: { unit: 'character', perMillion: 10, charactersPerHan: 2 },
    priceSource: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'qwen',
    voices: QWEN_SPEECH_VOICES,
    defaultVoiceIds: ['Cherry', 'Ethan'],
    languagesNote: 'Speaks Chinese, English, French, German, Italian, '
      + 'Japanese, Korean, Portuguese, Russian and Spanish.',
  },
  {
    id: 'deepseek-tts',
    apiId: 'deepseek-tts',
    route: 'deepseek',
    providerName: 'DeepSeek',
    vendorName: 'DeepSeek',
    name: 'DeepSeek TTS',
    description: 'Speech in 10 languages. The price is half of the list '
      + 'price, a discount for a limited time.',
    price: { unit: 'character', perMillion: 22.5, charactersPerHan: 2 },
    priceSource: 'https://api-docs.deepseek.com/quick_start/pricing',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'deepseek',
    voices: DEEPSEEK_SPEECH_VOICES,
    defaultVoiceIds: ['stella', 'tide'],
    languagesNote: 'Speaks Chinese, Cantonese, English, Japanese, Korean, '
      + 'Malay, Arabic, Indonesian, Thai and Vietnamese.',
  },
  {
    id: 'openrouter:google/gemini-3.8-flash-lite-tts',
    apiId: 'google/gemini-3.8-flash-lite-tts',
    route: 'openrouter',
    providerName: 'OpenRouter',
    vendorName: 'Google',
    name: 'Gemini 3.8 Flash-Lite TTS',
    description: 'Fast speech in more than 100 languages, on your OpenRouter '
      + 'account.',
    price: GEMINI_FLASH_LITE_PRICE,
    laterPrices: GEMINI_FLASH_LITE_LATER_PRICES,
    priceSource: 'https://openrouter.ai/google/gemini-3.8-flash-lite-tts',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'gemini',
    voices: GEMINI_SPEECH_VOICES,
    defaultVoiceIds: GEMINI_DEFAULT_VOICES,
    languagesNote: GEMINI_VOICES_NOTE,
  },
  {
    id: 'openrouter:x-ai/grok-voice-tts-1.0',
    apiId: 'x-ai/grok-voice-tts-1.0',
    route: 'openrouter',
    providerName: 'OpenRouter',
    vendorName: 'xAI',
    name: 'Grok TTS',
    description: 'Expressive speech on your OpenRouter account.',
    price: { unit: 'character', perMillion: 15 },
    priceSource: 'https://openrouter.ai/x-ai/grok-voice-tts-1.0',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'grok',
    voices: GROK_GATEWAY_VOICES,
    defaultVoiceIds: GROK_DEFAULT_VOICES,
    languagesNote: GROK_LANGUAGES_NOTE,
  },
  {
    id: 'openrouter:elevenlabs/eleven-v4-turbo',
    apiId: 'elevenlabs/eleven-v4-turbo',
    route: 'openrouter',
    providerName: 'OpenRouter',
    vendorName: 'ElevenLabs',
    name: 'Eleven v4 Turbo',
    description: 'Lifelike speech on your OpenRouter account.',
    price: { unit: 'character', perMillion: 40 },
    priceSource: 'https://openrouter.ai/elevenlabs/eleven-v4-turbo',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'elevenlabs',
    voices: ELEVENLABS_SPEECH_VOICES,
    defaultVoiceIds: ELEVENLABS_DEFAULT_VOICES,
    languagesNote: 'Every voice speaks many languages, with its own accent.',
  },
  {
    id: 'vercel:google/gemini-3.8-flash-lite-tts',
    apiId: 'google/gemini-3.8-flash-lite-tts',
    route: 'vercel',
    providerName: 'Vercel AI Gateway',
    vendorName: 'Google',
    name: 'Gemini 3.8 Flash-Lite TTS',
    description: 'Fast speech in more than 100 languages, on your Vercel AI '
      + 'Gateway account.',
    price: GEMINI_FLASH_LITE_PRICE,
    laterPrices: GEMINI_FLASH_LITE_LATER_PRICES,
    priceSource: 'https://vercel.com/ai-gateway/models/gemini-3.8-flash-lite-tts',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'gemini',
    voices: GEMINI_SPEECH_VOICES,
    defaultVoiceIds: GEMINI_DEFAULT_VOICES,
    languagesNote: GEMINI_VOICES_NOTE,
  },
  {
    id: 'vercel:spacexai/grok-tts',
    apiId: 'spacexai/grok-tts',
    route: 'vercel',
    providerName: 'Vercel AI Gateway',
    vendorName: 'xAI',
    name: 'Grok TTS',
    description: 'Expressive speech on your Vercel AI Gateway account.',
    price: { unit: 'character', perMillion: 15 },
    priceSource: 'https://vercel.com/ai-gateway/models/grok-tts',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'grok',
    voices: GROK_GATEWAY_VOICES,
    defaultVoiceIds: GROK_DEFAULT_VOICES,
    languagesNote: GROK_LANGUAGES_NOTE,
  },
  {
    id: 'vercel:elevenlabs/eleven-flash-v2.5',
    apiId: 'elevenlabs/eleven-flash-v2.5',
    route: 'vercel',
    providerName: 'Vercel AI Gateway',
    vendorName: 'ElevenLabs',
    name: 'Eleven Flash v2.5',
    description: 'Fast lifelike speech on your Vercel AI Gateway account.',
    price: { unit: 'character', perMillion: 40 },
    priceSource: 'https://vercel.com/ai-gateway/models/eleven-flash-v2.5',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'elevenlabs',
    voices: ELEVENLABS_SPEECH_VOICES,
    defaultVoiceIds: ELEVENLABS_DEFAULT_VOICES,
    languagesNote: 'Speaks 32 languages, with Ukrainian among them.',
  },
  {
    id: 'cloudflare:google/gemini-3.8-flash-lite-tts',
    apiId: 'google/gemini-3.8-flash-lite-tts',
    route: 'cloudflare',
    providerName: 'Cloudflare AI Gateway',
    vendorName: 'Google',
    name: 'Gemini 3.8 Flash-Lite TTS',
    description: 'Fast speech in more than 100 languages, on your Cloudflare '
      + 'account.',
    price: GEMINI_FLASH_LITE_PRICE,
    laterPrices: GEMINI_FLASH_LITE_LATER_PRICES,
    priceSource: 'https://developers.cloudflare.com/ai/models/google/gemini-3.8-flash-lite-tts/',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'gemini',
    voices: GEMINI_SPEECH_VOICES,
    defaultVoiceIds: GEMINI_DEFAULT_VOICES,
    languagesNote: GEMINI_VOICES_NOTE,
  },
  {
    id: 'cloudflare:xai/grok-tts',
    apiId: 'xai/grok-tts',
    route: 'cloudflare',
    providerName: 'Cloudflare AI Gateway',
    vendorName: 'xAI',
    name: 'Grok TTS',
    description: 'Expressive speech on your Cloudflare account.',
    price: { unit: 'character', perMillion: 15 },
    priceSource: 'https://developers.cloudflare.com/ai/models/xai/grok-tts/',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'grok',
    voices: GROK_GATEWAY_VOICES,
    defaultVoiceIds: GROK_DEFAULT_VOICES,
    languagesNote: GROK_LANGUAGES_NOTE,
  },
  {
    id: 'cloudflare:elevenlabs/eleven-flash-v2-5',
    apiId: 'elevenlabs/eleven-flash-v2-5',
    route: 'cloudflare',
    providerName: 'Cloudflare AI Gateway',
    vendorName: 'ElevenLabs',
    name: 'Eleven Flash v2.5',
    description: 'Fast lifelike speech on your Cloudflare account.',
    price: { unit: 'character', perMillion: 50 },
    priceSource: 'https://developers.cloudflare.com/ai/models/elevenlabs/eleven-flash-v2-5/',
    priceCheckedAt: CHECKED_AT,
    voiceSet: 'elevenlabs',
    voices: ELEVENLABS_SPEECH_VOICES,
    defaultVoiceIds: ELEVENLABS_DEFAULT_VOICES,
    languagesNote: 'Speaks 32 languages, with Ukrainian among them.',
  },
]
