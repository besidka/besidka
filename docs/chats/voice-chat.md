# Voice chat (two-way)

Voice chat lets the user talk with the chat model out loud (BES-702, parent
BES-16). It is not dictation: `docs/chats/voice-input.md` covers speech that
becomes text in the composer.

**State:** the server part is built. The browser part, the settings screen
and the public legal texts are not. The `voice-chat` flag is
`internalFeature` (off, admins only, with a Labs opt-in because it spends the
user's key). The owner decides when users get it.

## How it works

A live voice model (GPT-Live 1.2, on the user's own OpenAI key) listens and
speaks. It answers greetings and thanks itself and hands every question of
substance to the chat model picked in the model picker (owner decision,
2026-12-24). So the answer has the same model, tools, memory and history as a
typed message, and stays in the chat.

1. The browser makes a WebRTC offer and posts it to the start route.
2. The server creates the session with the user's key and returns the
   provider's answer. The key never reaches the browser.
3. Audio flows between the browser and the provider. Besidka never sees it.
4. The voice model signals that a question needs the chat model. The browser
   sends that question through the normal send route and gives the reply back
   to be spoken.

A direct key only: no gateway serves a two-way voice session, and a direct
key never goes through a gateway.

## Files

| Area | Files |
|---|---|
| Catalog | `shared/utils/voice-chat-models.ts` (curated by hand: price, voices). Not in `providers/*.ts`, because that catalog is inlined into the runtime config of every page |
| Shared rules | `shared/utils/voice-chat.ts`: limits, zod schemas, model and voice choice, settings merge, seconds and cost. Types in `shared/types/voice-chat.d.ts` |
| Table | `server/db/schemas/voice-calls.ts`, `messages.voice_call_id`, `user_settings.voice_chat` |
| Routes | `server/api/v1/voice-chat/calls/` |
| Server helpers | `server/utils/voice-chat/`: `route.ts` (common checks), `calls.ts` (rows, hang up, cleanup), `turns.ts`, `seed.ts`, `instructions.ts`, `openai-live.ts`, `provider-errors.ts`, `settings.ts` |

## Routes

All of them check, in this order: same site, session, flag, rate limit.
Every response is `private, no-store`.

| Route | What it does |
|---|---|
| `POST /api/v1/voice-chat/calls` | Starts a call. Then checks the body, the legal consent, the model and its key, the accepted provider notice, the chat owner and the Google data guard. Only then it closes an older open call, claims the row and creates the paid session |
| `POST .../calls/:id/usage` | Stores the seconds of a running call |
| `POST .../calls/:id/end` | Stores the final seconds and the reason, and hangs up at the provider in case the browser could not. Safe to repeat: the first reason stays |
| `POST .../calls/:id/turns` | Saves what the voice model answered itself as a user and an assistant message |

**One call per user.** The partial unique index `uq_voice_calls_open_user`
is the lock. A new start closes the open call as `replaced` and hangs it up.
When two starts race, the loser hangs up its own session and gets a 409.

**Turns.** The order of messages is the order of their ids, and a user
message must be followed by its reply. So turns are refused with 409 while
the chat model answers, while the last message is a question without a
reply, and while the last reply waits for an approval or for its next tool
round, because it can go on only as the last message. The browser sends them
again. The pairs go in one batch, and each row is written only while the row
before it is still the last message of the chat, so a question that arrives
in the meantime stops the batch (409). Message ids make a repeat harmless.
Turns are taken for two minutes after the end of the call. The texts come
from the browser, so they are stored as plain text parts only and carry
`voice_call_id`. They repeat the tools and the reasoning level of the last
question, because a reopened chat continues with those of its last message.

## What the voice provider gets

- The audio, from the browser.
- Fixed English instructions (`instructions.ts`), the starting language (the
  voice input `language` setting) and the grammatical gender of the voice.
- The end of the chat: text of at most 20 messages, 2,000 characters each and
  4,000 estimated tokens in total. No files, tool results, reasoning, memory
  or project instructions.
- Later in the call, the replies of the chat model, to speak them.

`store: false` asks OpenAI to keep no recording. The browser may send only
five client events; it cannot change the instructions or the voice.

A chat that holds Google data passes `assertGoogleDataRecipient`. OpenAI on
the user's key is an allowed recipient. For Gemini Live (BES-703) the check
must also run for data that enters the chat during the call.

## Settings

`user_settings.voice_chat`: `model`, `presentation` (`feminine` or
`masculine`), `voices` (one voice for each provider and presentation) and
`noticeAckProviders`. A switch between female and male, or between
providers, keeps the voice picked under each. A retired voice falls back to
the default of the same presentation: Gleam or Meridian. The presentation
comes from OpenAI's voice table; `marin` has none there, so it is not
offered. No voice is made for Ukrainian. A new choice applies from the next
call, because a session cannot change its voice.

## Seconds and cost

GPT-Live 1.2 costs $0.05 for a minute of active time and $0.02 for a minute
of standby, and the start of a session costs 15 seconds. A muted microphone
still counts as active. The session goes to standby after 60 seconds without
speech. The browser must end the call after 5 minutes of standby or 30
minutes in total (`limits` in the start response).

The browser reports seconds from the provider's usage events. The server
never lets them go down or pass the time since the start, and it computes the
cost from the catalog. The figures are for display and statistics; OpenAI
bills the user, not Besidka.

## Logging

`attributes.voiceChat`: action, outcome, provider, model, seed message count,
latency, seconds, cost, turn counts and error codes. Never the session
description, the text, the voice choice or a provider message.

## Deletion

`voice_calls` has no foreign key. `deleteChat`, the bulk delete and
`purgeUserData` delete the rows. See `docs/d1-restore-reconciliation.md` for
a restore.

## Not built yet

- The browser transport, the bridge to the send route and the short sound
  while the chat model starts to answer
- The call bar, the settings card, voice samples and the first-use notice
- Call cost in the chat cost and the usage statistics
- The Privacy Policy, Terms and notice texts. They must be live before the
  flag opens to users
- Gemini Live (BES-703), and the turn-based chain for other keys (BES-704)
