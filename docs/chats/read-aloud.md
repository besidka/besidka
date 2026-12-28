# Read aloud (BES-704)

"Read aloud" in the menu of a reply reads its text with a voice. The flag is
`read-aloud` (`shared/utils/features/registry.ts`), released to every account
without a Labs opt-in, because a reply is read only when the user asks for it.
The notice `2026-12-read-aloud` went out with the change that opened it.

## Who reads

`resolveReadAloudModel()` in `shared/utils/read-aloud.ts` decides, on the
server and in the browser in the same way:

1. The saved model, while the user has its key. Without the key the player asks
   for it. It never moves to another provider.
2. Without a choice, the default model of the site (BES-797) with a key, else
   the first of Google, OpenAI and xAI with a key.
3. Else the voice of the device (`model: 'device'` when the user picked it).

DeepSeek and Qwen need a choice, because they speak few languages (Ukrainian is
not among them) and sit outside of the EU and the US, so an admin cannot set
their models as the default of the site either. A gateway always needs a
choice (`docs/providers/gateways.md`).

### The voice of the device

The Web Speech API, only with voices that have `localService`. Chrome also lists
online voices of Google. Those send the text away, and the app promises that
the device voice does not. The browser needs a language, so
`app/utils/read-aloud/language.ts` finds it from the letters and common words.
When the device has no voice for it, the notice leads to Preferences.

### Provider voices

`shared/utils/read-aloud-models.ts` holds the models, voices and prices. Check
the source of each price before you change it.

| Route | How | Sound |
|---|---|---|
| Google | AI SDK speech model | WAV |
| OpenAI | one Realtime session for each part, see below | PCM in WAV |
| xAI | AI SDK speech model | MP3 |
| DeepSeek | `POST /v1/tools/tts` | WAV |
| Qwen | DashScope, answers with the address of a file | WAV |
| OpenRouter | `POST /api/v1/audio/speech` | WAV for Gemini, else MP3 |
| Vercel AI Gateway | AI SDK gateway speech model | WAV for Gemini, else MP3 |
| Cloudflare AI Gateway | `POST /ai/run`, base64 or an address in R2 | WAV or MP3 |

Anthropic and Moonshot AI have no text to speech API.

**Never add OpenAI `tts-1`, `tts-1-hd` or `gpt-4o-mini-tts`.** They shut down on
2027-01-06, and OpenAI names the Realtime model as the replacement. So
`server/utils/read-aloud/openai-speech.ts` opens a WebSocket from the Worker
with the key in a header. It works only in the Workers runtime, not in
`pnpm run dev`. The model is a chat model, so fixed instructions tell it to read
word for word. It can still change a word, and the picker says so.

OpenRouter checks the balance before a request against the longest sound that the
model can make. So Gemini can answer 402 on a small balance that is enough for
the other voices (seen on 2026-12-26).

A file address in an answer is read only over HTTPS on the expected host
(`downloadSpeech`), without redirects.

## Parts

`getReadAloudPieces()` cuts a reply into parts of at most 600 characters (the
limit of Qwen) at the ends of sentences, with a short first part so that the
voice starts soon. Code blocks, tables, error cards, tool results, reasoning and files
are left out. Brackets go away, because some voices take `[whisper]` as an
instruction. The server and the browser cut the same saved parts in the same
way, so a request holds only the number of a part.

## The route

`server/utils/read-aloud/speech.ts` holds what this route shares with the speech
route of a [voice chat](voice-chat.md): the model, its key, the notice, the
consent, the request to the provider and the cost.

`POST /api/v1/read-aloud/speech` with `{ chatSlug, messageId, piece, model }`.
Checks, in this order: same site, session, flag, 60 requests a minute, body,
legal consent, the model (409 when it changed in another tab), the key, the
accepted notice, the transfer consent (DeepSeek, Qwen), the chat and its owner,
the Google data guard. The text comes from the database, never from the
request, so the route cannot speak other texts on the user's key.

An accepted notice counts for one company: `xai`, or `openrouter:elevenlabs` for a
model under a gateway (`getReadAloudRecipientId`). A gateway passes the text on
to different companies, and the notice names one of them.

The answer is the sound, with the number of parts and the usage in headers.
Nothing of the text or the sound is stored or logged.

## Playback

`app/composables/read-aloud.ts` keeps one reading for the tab, outside of the
components, because the menu that starts it closes at once.

- The press plays 10 ms of silence first. iOS lets a page play sound only from
  a press, and the first part arrives later.
- One part is loaded ahead. Closing or stopping aborts it, but the provider can
  bill it.
- The parts of the last reply stay in memory, so hearing it again is free.
- It stops on another chat, on leaving the page and when dictation or a voice
  chat starts, and it does not start while one of them runs, because the
  microphone would hear it.
- Another model picked while a reply is read takes over at the next part that is
  not loaded yet. When it needs a notice, the reading stops there and goes on
  from the same part after the user agrees.

## Cost

Each part adds to `messages.read_aloud`, an object by model, in one `UPDATE`
with `json_set`, because two parts can end together. The cost shows in the menu
of the reply, in the chat context panel, in `/cost` and in `/stats`, and is part
of the total of the chat. It is an estimate: characters for most models, text
tokens and seconds of sound for Google and OpenAI. A copy of a chat (branch) and
a shared chat do not carry it.

## Not built

- A recorded sample for the voices of OpenAI, Qwen, DeepSeek and ElevenLabs. The
  voices of Google and xAI use the recordings of voice chats.
- Reading while the reply is still written. A voice chat does that, see
  "Without a live voice model" in [voice chat](voice-chat.md).
