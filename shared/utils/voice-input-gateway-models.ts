import type { GatewayId } from '#shared/types/gateways.d'
import type {
  TranscriptionModel,
  VoiceInputLanguages,
} from '#shared/types/voice-input.d'
import {
  perMinutePrice,
  resolveTranscriptionPriceTier,
  tokenPrice,
} from '#shared/utils/voice-input-price'

/**
 * Speech-to-text models reachable through a gateway the user brought
 * (BES-608). Hand-curated like the direct voice models, because no gateway
 * catalog states the languages a model knows, OpenRouter's catalog mixes
 * price units (per second, per token, per hour for Microsoft), and Cloudflare's
 * own catalog route lists only `@cf` models. Checked against
 * `https://ai-gateway.vercel.sh/v1/models`,
 * `https://openrouter.ai/api/v1/models?output_modalities=transcription` and
 * the Cloudflare model pages on 2026-12-14
 * (project file `bes-23/research/04-all-stt-models-2026-12-14.md`), and the
 * two live price lists again on 2026-12-24 (BES-686).
 *
 * Left out on purpose: models with a shutdown date (OpenAI `whisper-1` and
 * `gpt-4o-*-transcribe`, OpenRouter `mai-transcribe-1.5`), stream-only
 * models, asynchronous file jobs (`*-filetrans`), OpenRouter's `:free` and
 * `:batch` variants, and Vercel's `fish-audio/transcribe-2-pro`, listed at $0
 * (a placeholder price, not a free model). That is why Fish Audio
 * Transcribe 1 has a replacement on OpenRouter only.
 *
 * `.github/workflows/voice-models-drift-check.yml` compares this list with
 * those catalogs twice a week and raises a Linear alert for new, missing,
 * repriced or retiring models (BES-616); ids left out on purpose are listed
 * in `providers/data/reviewed-uncurated-voice-models.json`.
 *
 * `count` is the number of languages the provider documents. `unknown`
 * coverage means the provider publishes no count; the picker then shows a
 * neutral language icon instead of guessing a color.
 */

type GatewayTranscriptionModel = Omit<TranscriptionModel, 'priceTier'>

const CHECKED_AT = '2026-12-14'

const LIVE_PRICES_CHECKED_AT = '2026-12-24'

const VERCEL_SOURCE = 'https://vercel.com/ai-gateway/models'

const OPENROUTER_SOURCE = 'https://openrouter.ai/models?output_modalities=transcription'

const CLOUDFLARE_SOURCE = 'https://developers.cloudflare.com/ai/models/'

function languages(
  count: number | null,
  hint: VoiceInputLanguages['hint'] = 'single',
): VoiceInputLanguages {
  if (count === null) {
    return { coverage: 'unknown', autoDetect: true, hint }
  }

  return { coverage: 'broad', count, autoDetect: true, hint }
}

/** https://docs.inworld.ai/stt/languages.md, the same list for both models. */
const INWORLD_LANGUAGES = [
  'ar', 'cs', 'da', 'de', 'el', 'en', 'es', 'fa', 'fi', 'fil', 'fr', 'hi',
  'hu', 'id', 'it', 'ja', 'ko', 'mk', 'ms', 'nl', 'pl', 'pt', 'ro', 'ru',
  'sv', 'th', 'tr', 'vi', 'yue', 'zh',
]

function inworldLanguages(
  hint: VoiceInputLanguages['hint'],
): VoiceInputLanguages {
  return {
    coverage: 'listed',
    codes: INWORLD_LANGUAGES,
    autoDetect: true,
    hint,
  }
}

function vercel(
  id: string,
  name: string,
  description: string,
  price: TranscriptionModel['price'],
  languageInfo: VoiceInputLanguages,
): GatewayTranscriptionModel {
  return {
    id,
    name,
    description,
    price,
    languages: languageInfo,
    returnsLanguage: false,
    priceSource: VERCEL_SOURCE,
    priceCheckedAt: LIVE_PRICES_CHECKED_AT,
  }
}

function openrouter(
  id: string,
  name: string,
  description: string,
  price: TranscriptionModel['price'],
  languageInfo: VoiceInputLanguages,
): GatewayTranscriptionModel {
  return {
    id,
    name,
    description,
    price,
    languages: languageInfo,
    returnsLanguage: false,
    priceSource: OPENROUTER_SOURCE,
    priceCheckedAt: LIVE_PRICES_CHECKED_AT,
  }
}

const CLOUDFLARE_PARTNER_NOTE = 'Billed to your Cloudflare credits, or to '
  + 'this provider\'s key if you stored one in your AI Gateway.'

function cloudflare(
  id: string,
  name: string,
  description: string,
  price: TranscriptionModel['price'],
  languageInfo: VoiceInputLanguages,
  dataNote?: string,
): GatewayTranscriptionModel {
  return {
    id,
    name,
    description,
    price,
    languages: languageInfo,
    returnsLanguage: false,
    ...(dataNote ? { dataNote } : {}),
    priceSource: CLOUDFLARE_SOURCE,
    priceCheckedAt: CHECKED_AT,
  }
}

const vercelModels: GatewayTranscriptionModel[] = [
  vercel(
    'openai/gpt-transcribe',
    'GPT Transcribe',
    'OpenAI speech-to-text, routed by Vercel AI Gateway.',
    perMinutePrice(0.0045),
    { coverage: 'broad', autoDetect: true, hint: 'multiple' },
  ),
  vercel(
    'google/gemini-transcribe-1',
    'Gemini Transcribe 1',
    'Google speech-to-text that switches languages within one phrase.',
    tokenPrice(1.25, 7.5, 25, 0.0032),
    languages(93, 'multiple'),
  ),
  vercel(
    'google/gemini-3.5-transcribe',
    'Gemini 3.5 Transcribe',
    'The previous Google speech-to-text generation.',
    tokenPrice(2, 12, 25, 0.005),
    languages(85, 'multiple'),
  ),
  vercel(
    'spacexai/grok-stt',
    'Grok STT',
    'xAI speech-to-text, routed by Vercel AI Gateway.',
    perMinutePrice(0.00168),
    languages(25, 'none'),
  ),
  vercel(
    'elevenlabs/scribe-v2',
    'Scribe v2',
    'ElevenLabs speech-to-text.',
    perMinutePrice(0.003333),
    languages(90, 'none'),
  ),
  vercel(
    'assemblyai/stt-3.7',
    'AssemblyAI STT-3.7',
    'AssemblyAI\'s current speech-to-text model.',
    perMinutePrice(0.0035),
    languages(32, 'none'),
  ),
  vercel(
    'assemblyai/universal-2',
    'AssemblyAI Universal-2',
    'AssemblyAI model with the widest language list.',
    perMinutePrice(0.0025),
    languages(99, 'none'),
  ),
  vercel(
    'microsoft/mai-transcribe-2.5',
    'MAI-Transcribe 2.5',
    'Microsoft speech-to-text.',
    perMinutePrice(0.00167),
    languages(60, 'none'),
  ),
  vercel(
    'microsoft/mai-transcribe-2',
    'MAI-Transcribe 2',
    'The previous Microsoft speech-to-text model.',
    perMinutePrice(0.00167),
    languages(60, 'none'),
  ),
  vercel(
    'deepgram/nova-3',
    'Deepgram Nova-3',
    'Deepgram speech-to-text.',
    perMinutePrice(0.0043),
    { coverage: 'broad', autoDetect: true, hint: 'single' },
  ),
  vercel(
    'deepgram/nova-3-medical',
    'Deepgram Nova-3 Medical',
    'Deepgram speech-to-text tuned for medical terms. English only.',
    perMinutePrice(0.0043),
    { coverage: 'listed', codes: ['en'], autoDetect: false, hint: 'none' },
  ),
  vercel(
    'mistral/voxtral-small-transcribe-3.1',
    'Voxtral Small Transcribe 3.1',
    'Mistral\'s larger speech-to-text model.',
    perMinutePrice(0.004),
    languages(54, 'none'),
  ),
  vercel(
    'mistral/voxtral-mini-transcribe-3.1',
    'Voxtral Mini Transcribe 3.1',
    'Mistral\'s small speech-to-text model.',
    perMinutePrice(0.0035),
    languages(54, 'none'),
  ),
  vercel(
    'mistral/voxtral-small-transcribe-3',
    'Voxtral Small Transcribe 3',
    'The previous larger Mistral speech-to-text model.',
    perMinutePrice(0.004),
    languages(50, 'none'),
  ),
  vercel(
    'mistral/voxtral-mini-transcribe-3',
    'Voxtral Mini Transcribe 3',
    'The previous small Mistral speech-to-text model.',
    perMinutePrice(0.0035),
    languages(50, 'none'),
  ),
  vercel(
    'inworld/inworld-stt-1.5',
    'Inworld STT-1.5',
    'Inworld\'s current speech-to-text model.',
    perMinutePrice(0.001667),
    inworldLanguages('none'),
  ),
  vercel(
    'inworld/inworld-stt-1',
    'Inworld STT-1',
    'The previous Inworld speech-to-text model.',
    perMinutePrice(0.001667),
    inworldLanguages('none'),
  ),
  {
    ...vercel(
      'fish-audio/transcribe-1',
      'Fish Audio Transcribe 1',
      'Fish Audio speech-to-text.',
      perMinutePrice(0.006),
      languages(null, 'none'),
    ),
    retiredAt: '2026-12-31',
  },
]

const openrouterModels: GatewayTranscriptionModel[] = [
  openrouter(
    'openai/gpt-transcribe',
    'GPT Transcribe',
    'OpenAI speech-to-text, routed by OpenRouter.',
    perMinutePrice(0.0045),
    { coverage: 'broad', autoDetect: true, hint: 'single' },
  ),
  openrouter(
    'openai/whisper-large-v3',
    'Whisper Large V3',
    'Open-weight Whisper, served by several hosts.',
    perMinutePrice(0.00045),
    languages(99),
  ),
  openrouter(
    'openai/whisper-large-v3-turbo',
    'Whisper Large V3 Turbo',
    'Faster open-weight Whisper.',
    perMinutePrice(0.0002),
    languages(99),
  ),
  openrouter(
    'google/gemini-3.5-transcribe',
    'Gemini 3.5 Transcribe',
    'Google speech-to-text, routed by OpenRouter.',
    tokenPrice(2, 12, 25, 0.005),
    languages(85),
  ),
  openrouter(
    'google/chirp-3',
    'Chirp 3',
    'Google Cloud speech-to-text.',
    perMinutePrice(0.016),
    languages(24),
  ),
  openrouter(
    'x-ai/grok-stt-2.0',
    'Grok STT 2.0',
    'xAI speech-to-text, routed by OpenRouter.',
    perMinutePrice(0.00167),
    languages(25),
  ),
  openrouter(
    'deepgram/nova-3',
    'Deepgram Nova-3',
    'Deepgram speech-to-text.',
    perMinutePrice(0.0043),
    { coverage: 'broad', autoDetect: true, hint: 'single' },
  ),
  openrouter(
    'elevenlabs/scribe-v3',
    'Scribe v3',
    'ElevenLabs\'s current speech-to-text model.',
    perMinutePrice(0.003333),
    languages(90),
  ),
  openrouter(
    'elevenlabs/scribe-v2',
    'Scribe v2',
    'The previous ElevenLabs model.',
    perMinutePrice(0.00367),
    languages(90),
  ),
  openrouter(
    'elevenlabs/scribe-v2-medical',
    'Scribe v2 Medical',
    'ElevenLabs speech-to-text tuned for medical terms.',
    perMinutePrice(0.00367),
    languages(null),
  ),
  openrouter(
    'assemblyai/universal-3-6-pro',
    'AssemblyAI Universal-3.6 Pro',
    'AssemblyAI\'s current speech-to-text model.',
    perMinutePrice(0.005),
    languages(32),
  ),
  openrouter(
    'assemblyai/universal-3-5-pro',
    'AssemblyAI Universal-3.5 Pro',
    'The previous AssemblyAI model.',
    perMinutePrice(0.005),
    languages(18),
  ),
  openrouter(
    'microsoft/mai-transcribe-2.5',
    'MAI-Transcribe 2.5',
    'Microsoft speech-to-text.',
    perMinutePrice(0.00167),
    languages(60),
  ),
  openrouter(
    'microsoft/mai-transcribe-2',
    'MAI-Transcribe 2',
    'The previous Microsoft speech-to-text model.',
    perMinutePrice(0.00167),
    languages(60),
  ),
  openrouter(
    'microsoft/azure-llm-speech',
    'Azure LLM Speech',
    'Microsoft Azure speech-to-text with the widest language list.',
    perMinutePrice(0.006),
    languages(100),
  ),
  openrouter(
    'mistralai/voxtral-small-transcribe-3-1',
    'Voxtral Small Transcribe 3.1',
    'Mistral\'s larger speech-to-text model.',
    perMinutePrice(0.004),
    languages(54),
  ),
  openrouter(
    'mistralai/voxtral-mini-transcribe-3-1',
    'Voxtral Mini Transcribe 3.1',
    'Mistral\'s small speech-to-text model.',
    perMinutePrice(0.0035),
    languages(54),
  ),
  openrouter(
    'mistralai/voxtral-small-transcribe-3-0',
    'Voxtral Small Transcribe 3',
    'The previous larger Mistral speech-to-text model.',
    perMinutePrice(0.004),
    languages(50),
  ),
  openrouter(
    'mistralai/voxtral-mini-transcribe-3-0',
    'Voxtral Mini Transcribe 3',
    'The previous small Mistral speech-to-text model.',
    perMinutePrice(0.0035),
    languages(50),
  ),
  openrouter(
    'mistralai/voxtral-mini-transcribe',
    'Voxtral Mini Transcribe',
    'An older small Mistral speech-to-text model.',
    perMinutePrice(0.003),
    languages(13),
  ),
  openrouter(
    'mistralai/voxtral-small-24b-2507-stt',
    'Voxtral Small 24B',
    'Open-weight Voxtral, served by DeepInfra.',
    perMinutePrice(0.003),
    languages(8),
  ),
  openrouter(
    'mistralai/voxtral-mini-3b-2507',
    'Voxtral Mini 3B',
    'Small open-weight Voxtral, served by DeepInfra.',
    perMinutePrice(0.001),
    languages(8),
  ),
  openrouter(
    'qwen/qwen-audio-3.1-asr-flash',
    'Qwen-Audio 3.1 ASR Flash',
    'Alibaba speech-to-text, served from Alibaba Cloud International.',
    tokenPrice(0.15, 0.47, 25, 0.0003),
    languages(40),
  ),
  openrouter(
    'qwen/qwen3-asr-1.7b',
    'Qwen3 ASR 1.7B',
    'Open-weight Qwen speech-to-text with Chinese dialects.',
    perMinutePrice(0.00045),
    languages(30),
  ),
  openrouter(
    'qwen/qwen3-asr-0.6b',
    'Qwen3 ASR 0.6B',
    'Small open-weight Qwen speech-to-text.',
    perMinutePrice(0.0002),
    languages(30),
  ),
  openrouter(
    'nvidia/nemotron-3.5-transcribe',
    'Nemotron 3.5 Transcribe',
    'NVIDIA speech-to-text.',
    perMinutePrice(0.001),
    languages(40),
  ),
  openrouter(
    'nvidia/nemotron-3.5-asr-streaming-multilingual-0.6b',
    'Nemotron 3.5 ASR 0.6B',
    'Small NVIDIA speech-to-text model.',
    perMinutePrice(0.0002),
    languages(40),
  ),
  openrouter(
    'nvidia/parakeet-tdt-0.6b-v3',
    'Parakeet TDT 0.6B v3',
    'NVIDIA speech-to-text for European languages.',
    perMinutePrice(0.001),
    languages(25),
  ),
  openrouter(
    'moondream/parakeet-ultra',
    'Parakeet Ultra',
    'Moondream\'s Parakeet speech-to-text.',
    perMinutePrice(0.001),
    languages(25),
  ),
  openrouter(
    'cohere/transcribe-2',
    'Cohere Transcribe 2',
    'Cohere speech-to-text.',
    perMinutePrice(0.0015),
    languages(14),
  ),
  openrouter(
    'cohere/transcribe-2-nano',
    'Cohere Transcribe 2 Nano',
    'Small, fast Cohere speech-to-text.',
    perMinutePrice(0.0005),
    languages(14),
  ),
  openrouter(
    'meta/muse-voice-transcribe-1.0',
    'Muse Voice Transcribe 1.0',
    'Meta speech-to-text.',
    perMinutePrice(0.003),
    languages(null),
  ),
  openrouter(
    'inworld/inworld-stt-1.5',
    'Inworld STT-1.5',
    'Inworld speech-to-text.',
    perMinutePrice(0.001667),
    inworldLanguages('single'),
  ),
  openrouter(
    'fish-audio/transcribe-1-pro',
    'Fish Audio Transcribe 1 Pro',
    'Fish Audio speech-to-text.',
    perMinutePrice(0.006),
    languages(null),
  ),
  {
    ...openrouter(
      'fish-audio/transcribe-1',
      'Fish Audio Transcribe 1',
      'Fish Audio speech-to-text.',
      perMinutePrice(0.006),
      languages(null),
    ),
    retiredAt: '2026-12-31',
    replacedBy: 'fish-audio/transcribe-1-pro',
  },
]

const cloudflareModels: GatewayTranscriptionModel[] = [
  cloudflare(
    '@cf/openai/whisper-large-v3-turbo',
    'Whisper Large V3 Turbo',
    'Whisper on Workers AI, billed to your Cloudflare account.',
    perMinutePrice(0.000513),
    languages(99),
  ),
  cloudflare(
    '@cf/openai/whisper',
    'Whisper',
    'The first Whisper on Workers AI. It takes no language hint.',
    perMinutePrice(0.000453),
    languages(99, 'none'),
  ),
  cloudflare(
    '@cf/deepgram/nova-3',
    'Deepgram Nova-3',
    'Deepgram on Workers AI, billed to your Cloudflare account.',
    perMinutePrice(0.0052),
    { coverage: 'broad', autoDetect: true, hint: 'single' },
  ),
  cloudflare(
    'xai/grok-stt',
    'Grok STT',
    'xAI speech-to-text through Cloudflare AI Gateway.',
    perMinutePrice(0.001667),
    languages(25),
    CLOUDFLARE_PARTNER_NOTE,
  ),
  cloudflare(
    'elevenlabs/scribe-v3',
    'Scribe v3',
    'ElevenLabs speech-to-text through Cloudflare AI Gateway.',
    perMinutePrice(0.003333),
    languages(90),
    CLOUDFLARE_PARTNER_NOTE,
  ),
  cloudflare(
    'assemblyai/universal-3.5-pro',
    'AssemblyAI Universal-3.5 Pro',
    'AssemblyAI speech-to-text through Cloudflare AI Gateway.',
    perMinutePrice(0.0035),
    languages(18),
    CLOUDFLARE_PARTNER_NOTE,
  ),
]

function withTier(model: GatewayTranscriptionModel): TranscriptionModel {
  return {
    ...model,
    priceTier: resolveTranscriptionPriceTier(model.price),
  }
}

/**
 * The gateway voice catalog in picker order: Cloudflare first (Workers AI
 * models need only the token the user already saved), then OpenRouter and
 * Vercel AI Gateway.
 */
export const GATEWAY_TRANSCRIPTION_MODELS: Readonly<
  Record<GatewayId, TranscriptionModel[]>
> = {
  cloudflare: cloudflareModels.map(withTier),
  openrouter: openrouterModels.map(withTier),
  vercel: vercelModels.map(withTier),
}

export const GATEWAY_TRANSCRIPTION_ORDER: GatewayId[] = [
  'cloudflare',
  'openrouter',
  'vercel',
]
