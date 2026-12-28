import { z } from 'zod'
import type {
  ReadAloudModel,
  ReadAloudPrice,
  ReadAloudSettings,
  ReadAloudSettingsPatch,
  ReadAloudVoice,
} from '#shared/types/read-aloud.d'
import { parsePersistedChatFailureNotice } from '#shared/utils/chat-failure-text'
import { stripModelCitationMarkers } from '#shared/utils/model-citation-markers'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import { createSpeechText, isDenseText } from '#shared/utils/speech-text'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'
import { VOICE_CHAT_PRESENTATIONS } from '#shared/utils/voice-chat'
import type { VoiceChatPresentation } from '#shared/utils/voice-chat'

export const READ_ALOUD_FEATURE_KEY = 'read-aloud'

/** Direct providers with text to speech. Always the user's own key. */
export const READ_ALOUD_PROVIDER_IDS = [
  'google',
  'openai',
  'xai',
  'qwen',
  'deepseek',
] as const

export const READ_ALOUD_GATEWAY_IDS = [
  'openrouter',
  'vercel',
  'cloudflare',
] as const

export const READ_ALOUD_ROUTE_IDS = [
  ...READ_ALOUD_PROVIDER_IDS,
  ...READ_ALOUD_GATEWAY_IDS,
] as const

export type ReadAloudGatewayId = typeof READ_ALOUD_GATEWAY_IDS[number]

export type ReadAloudRouteId = typeof READ_ALOUD_ROUTE_IDS[number]

/** Voices that several models share, so a picked voice stays with them. */
export const READ_ALOUD_VOICE_SET_IDS = [
  'gemini',
  'openai',
  'grok',
  'qwen',
  'deepseek',
  'elevenlabs',
] as const

export type ReadAloudVoiceSetId = typeof READ_ALOUD_VOICE_SET_IDS[number]

/**
 * The voice of the device: the browser reads with a voice that is installed
 * on it. It is free, needs no key and sends the text nowhere.
 */
export const DEVICE_VOICE_ID = 'device'

/** How many pieces the reply has, so the player can show its progress. */
export const READ_ALOUD_PIECES_HEADER = 'X-Read-Aloud-Pieces'

export const READ_ALOUD_USAGE_HEADER = 'X-Read-Aloud-Usage'

/** Qwen takes at most 600 characters in one request. */
const MAX_PIECE_CHARACTERS = 600

const MAX_DENSE_PIECE_CHARACTERS = 200

/** Short first pieces make the voice start sooner. */
const FIRST_PIECE_CHARACTERS = [160, 320]

/** About how many characters a voice reads in a minute. */
const CHARACTERS_PER_MINUTE = 850

const CHARACTERS_PER_TOKEN = 4

const MAX_PIECES = 2_000

/** The second line of a Markdown table with two columns or more. */
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/

const HAN_CHARACTER = /\p{Script=Han}/gu

export const DEFAULT_READ_ALOUD_SETTINGS: ReadAloudSettings = {
  model: null,
  presentation: 'feminine',
  voices: {},
  noticeAckRecipients: [],
}

const voiceIdSchema = z.string().min(1).max(64).optional()

const setVoicesSchema = z.object({
  feminine: voiceIdSchema,
  masculine: voiceIdSchema,
  any: voiceIdSchema,
}).strict()

export const readAloudSettingsPatchSchema = z.object({
  model: z.string().min(1).max(100).nullable(),
  presentation: z.enum(VOICE_CHAT_PRESENTATIONS),
  voices: z.partialRecord(z.enum(READ_ALOUD_VOICE_SET_IDS), setVoicesSchema),
  noticeAckRecipients: z.array(z.string().refine(isReadAloudRecipientId))
    .max(READ_ALOUD_MODELS.length),
}).partial().strict()

export const readAloudSpeechSchema = z.object({
  chatSlug: z.ulid(),
  messageId: z.string().min(1).max(64),
  piece: z.number().int().min(0).max(MAX_PIECES),
  /** The page shows the price and the voice of this model. */
  model: z.string().min(1).max(100),
}).strict()

export function resolveReadAloudSettings(
  value: Partial<ReadAloudSettings> | null | undefined,
): ReadAloudSettings {
  return {
    ...DEFAULT_READ_ALOUD_SETTINGS,
    ...(value ?? {}),
    voices: value?.voices ?? {},
    noticeAckRecipients: value?.noticeAckRecipients ?? [],
  }
}

/** Voices merge per voice set and presentation, like the voice chat ones. */
export function mergeReadAloudSettings(
  current: ReadAloudSettings,
  patch: ReadAloudSettingsPatch,
): ReadAloudSettings {
  const voices = { ...current.voices }

  for (const voiceSet of READ_ALOUD_VOICE_SET_IDS) {
    const patchVoices = patch.voices?.[voiceSet]

    if (patchVoices) {
      voices[voiceSet] = { ...voices[voiceSet], ...patchVoices }
    }
  }

  return {
    ...current,
    ...patch,
    voices,
    noticeAckRecipients: [...new Set([
      ...current.noticeAckRecipients,
      ...(patch.noticeAckRecipients ?? []),
    ])],
  }
}

export function findReadAloudModel(modelId: string): ReadAloudModel | null {
  return READ_ALOUD_MODELS.find(model => model.id === modelId) ?? null
}

export function isReadAloudGateway(
  route: ReadAloudRouteId,
): route is ReadAloudGatewayId {
  return (READ_ALOUD_GATEWAY_IDS as readonly string[]).includes(route)
}

/** The `keys.provider` value whose key a route needs. */
export function getReadAloudKeyProviderId(route: ReadAloudRouteId) {
  switch (route) {
    case 'vercel':
      return 'vercel-gateway'
    case 'cloudflare':
      return 'cloudflare-gateway'
    default:
      return route
  }
}

/** Whose model it is, for the logo and the filters of the model picker. */
export function getReadAloudVendorId(model: ReadAloudModel): string {
  if (!isReadAloudGateway(model.route)) {
    return model.route
  }

  switch (model.voiceSet) {
    case 'gemini':
      return 'google'
    case 'grok':
      return 'xai'
    default:
      return model.voiceSet
  }
}

/**
 * Who gets the text, for the accepted notices: the provider, or the gateway
 * with the company behind the model. A gateway passes the text on to
 * different companies, and the notice names one of them.
 */
export function getReadAloudRecipientId(model: ReadAloudModel): string {
  return isReadAloudGateway(model.route)
    ? `${model.route}:${getReadAloudVendorId(model)}`
    : model.route
}

function isReadAloudRecipientId(recipientId: string): boolean {
  return READ_ALOUD_MODELS.some((model) => {
    return getReadAloudRecipientId(model) === recipientId
  })
}

/** Who gets the text, for a sentence of the notice. */
export function describeReadAloudRecipients(model: ReadAloudModel): string {
  return isReadAloudGateway(model.route)
    ? `${model.providerName} and on to ${model.vendorName}`
    : model.providerName
}

/**
 * A model that may read without the person's own choice. DeepSeek, Qwen and
 * every gateway have no default model, so they always need a choice.
 */
export function canReadByDefault(model: ReadAloudModel): boolean {
  return READ_ALOUD_MODELS.some((candidate) => {
    return candidate.route === model.route
      && candidate.default
      && !isReadAloudGateway(candidate.route)
  })
}

/**
 * The model that reads the next reply: the saved one while it exists and has
 * a key, else the default model of the site (BES-797) when its provider has a
 * key, else the default model of the first direct provider with a key. A
 * saved model without a key never moves to another provider on its own, and
 * a gateway reads only when its model is the saved one.
 */
export function resolveReadAloudModel(
  savedModelId: string | null,
  hasKey: (keyProviderId: string) => boolean,
  defaultModelId?: string | null,
): ReadAloudModel | null {
  function isReady(model: ReadAloudModel): boolean {
    return hasKey(getReadAloudKeyProviderId(model.route))
  }

  if (savedModelId === DEVICE_VOICE_ID) {
    return null
  }

  const savedModel = savedModelId ? findReadAloudModel(savedModelId) : null

  if (savedModel) {
    return isReady(savedModel) ? savedModel : null
  }

  const siteDefault = findReadAloudModel(defaultModelId ?? '')
  const isSiteDefaultUsed = siteDefault
    && canReadByDefault(siteDefault)
    && isReady(siteDefault)

  if (isSiteDefaultUsed) {
    return siteDefault
  }

  return READ_ALOUD_MODELS.find((model) => {
    return model.default && !isReadAloudGateway(model.route) && isReady(model)
  }) ?? null
}

/** Whether the voices of a model come as female and male ones. */
export function hasReadAloudPresentations(model: ReadAloudModel): boolean {
  return model.voices.some(voice => voice.presentation !== null)
}

export function listReadAloudVoices(
  model: ReadAloudModel,
  presentation: VoiceChatPresentation,
): ReadAloudVoice[] {
  return hasReadAloudPresentations(model)
    ? model.voices.filter(voice => voice.presentation === presentation)
    : model.voices
}

/** A saved voice counts only while the model still offers it. */
export function resolveReadAloudVoice(
  model: ReadAloudModel,
  settings: ReadAloudSettings,
): ReadAloudVoice {
  const voices = listReadAloudVoices(model, settings.presentation)
  const savedKey = hasReadAloudPresentations(model)
    ? settings.presentation
    : 'any'
  const savedVoiceId = settings.voices[model.voiceSet]?.[savedKey]

  return voices.find(voice => voice.id === savedVoiceId)
    ?? voices.find(voice => model.defaultVoiceIds.includes(voice.id))
    ?? voices[0]
    ?? model.voices[0]!
}

/**
 * The model behind the voice of a running call. Only for a person who saved no
 * model: such a call speaks with a direct provider, and each of them has
 * voices of its own.
 */
export function findDefaultModelOfVoice(
  voiceId: string,
): ReadAloudModel | null {
  return READ_ALOUD_MODELS.find((model) => {
    return canReadByDefault(model)
      && model.voices.some(voice => voice.id === voiceId)
  }) ?? null
}

/** The price on a day, because a provider can announce a change ahead. */
export function getReadAloudPrice(
  model: Pick<ReadAloudModel, 'price' | 'laterPrices'>,
  date: Date = new Date(),
): ReadAloudPrice {
  const day = date.toISOString().slice(0, 10)
  const period = (model.laterPrices ?? [])
    .toSorted((first, second) => second.from.localeCompare(first.from))
    .find(candidate => candidate.from <= day)

  return period?.price ?? model.price
}

/** USD for one piece, for display and statistics only. */
export function computeReadAloudCost(
  model: Pick<ReadAloudModel, 'price' | 'laterPrices'>,
  text: string,
  seconds: number,
  date: Date = new Date(),
): number {
  const price = getReadAloudPrice(model, date)
  let priced: number

  if (price.unit === 'character') {
    const hanCharacters = text.match(HAN_CHARACTER)?.length ?? 0
    const extraPerHan = (price.charactersPerHan ?? 1) - 1

    priced = ([...text].length + hanCharacters * extraPerHan)
      * price.perMillion
  } else {
    priced = text.length / CHARACTERS_PER_TOKEN * price.inputText
      + seconds * price.audioTokensPerSecond * price.outputAudio
  }

  return Math.round(priced) / 1_000_000
}

/** USD for about one minute of speech. */
function estimateMinuteCost(price: ReadAloudPrice): number {
  const priced = price.unit === 'character'
    ? CHARACTERS_PER_MINUTE * price.perMillion
    : 60 * price.audioTokensPerSecond * price.outputAudio
      + CHARACTERS_PER_MINUTE / CHARACTERS_PER_TOKEN * price.inputText

  return Math.round(priced / 1_000) / 1_000
}

/** The price of a minute for a small badge, such as `~$0.013/min`. */
export function summarizeReadAloudPrice(
  model: Pick<ReadAloudModel, 'price' | 'laterPrices'>,
  date: Date = new Date(),
): string {
  return `~$${estimateMinuteCost(getReadAloudPrice(model, date))}/min`
}

/** The price as a user reads it, such as "about $0.013 a minute". */
export function describeReadAloudPrice(
  model: Pick<ReadAloudModel, 'price' | 'laterPrices'>,
  date: Date = new Date(),
): string {
  return `about $${estimateMinuteCost(getReadAloudPrice(model, date))} a minute`
}

interface ReadAloudPart {
  type?: unknown
  text?: unknown
}

/**
 * The prose of a reply. Error cards, tool results, reasoning and files are
 * not part of what the model says.
 */
export function getReadAloudText(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return ''
  }

  const texts = joinSplitAnswerText<ReadAloudPart | null>(parts)

  return texts.flatMap((part) => {
    return part?.type === 'text'
      && typeof part.text === 'string'
      && !parsePersistedChatFailureNotice(part.text)
      ? [stripModelCitationMarkers(part.text)]
      : []
  }).join('\n\n')
}

/**
 * Takes out tables without a line at their sides. A reply that is still
 * being written shows only later that a line was the head of such a table,
 * so the cutter of the voice chats cannot do it.
 */
function dropLooseTables(text: string): string {
  const lines = text.split('\n')
  const kept: string[] = []
  let isInTable = false

  for (const line of lines) {
    if (TABLE_DELIMITER.test(line) && kept.at(-1)?.includes('|')) {
      kept.pop()
      isInTable = true
    } else if (isInTable && !line.includes('|')) {
      isInTable = false
    }

    if (!isInTable) {
      kept.push(line)
    }
  }

  return kept.join('\n')
}

function getPieceLimit(text: string, index: number): number {
  const limit = isDenseText(text)
    ? MAX_DENSE_PIECE_CHARACTERS
    : MAX_PIECE_CHARACTERS

  return Math.min(limit, FIRST_PIECE_CHARACTERS[index] ?? limit)
}

/**
 * Cuts a reply into the texts of the single speech requests. The server and
 * the browser call it on the same parts, so a request needs only the number
 * of its piece. Whole sentences join up to the limit, because a voice sounds
 * better with more context. Brackets go away: some voices take the words
 * inside them as an instruction, such as `[whisper]`.
 */
export function getReadAloudPieces(parts: unknown): string[] {
  const speechText = createSpeechText()
  const text = dropLooseTables(getReadAloudText(parts))
  const sentences = [...speechText.add(text), ...speechText.finish()]
    .map(sentence => sentence.replace(/[[\]<>{}]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim())
    .filter(sentence => /[\p{L}\p{N}]/u.test(sentence))
  const pieces: string[] = []
  let current = ''

  for (const sentence of sentences) {
    const joined = current ? `${current} ${sentence}` : sentence

    if (current && joined.length > getPieceLimit(joined, pieces.length)) {
      pieces.push(current)
      current = sentence
    } else {
      current = joined
    }
  }

  if (current) {
    pieces.push(current)
  }

  return pieces.slice(0, MAX_PIECES)
}
