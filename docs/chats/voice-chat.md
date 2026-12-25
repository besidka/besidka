# Voice chat (two-way)

Voice chat lets the user talk with the chat model out loud (BES-702, parent
BES-16). It is not dictation: `docs/chats/voice-input.md` covers speech that
becomes text in the composer.

**State:** the server part, the browser part, the settings, the cost and the
public legal texts are built. The `voice-chat` flag is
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
| Browser | `app/utils/voice-chat/`: `transport.ts` (the interface of a provider), `openai-live.ts` (WebRTC and the events of GPT-Live), `bridge.ts` (what the user said becomes a question or small talk), `call.ts` (the rules of a call), `speech-text.ts` (Markdown to spoken sentences), `heard-sound.ts` |
| Screen | `app/composables/voice-call.ts` (the one call of the app), `app/components/ChatInput/VoiceCall/` (start button, bar, notice), `app/components/Settings/VoiceChat.vue` |
| Server helpers | `server/utils/voice-chat/`: `send.ts` (the mark and the spoken style in the send route), `route.ts` (common checks), `calls.ts` (rows, hang up, cleanup), `turns.ts`, `seed.ts`, `instructions.ts`, `openai-live.ts`, `provider-errors.ts`, `settings.ts` |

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

## From speech to the chat model and back

**The question.** The provider's signal carries no text, only a time. The
question is what the user said since the last closed turn. A new turn starts
when the user speaks after a reply and at least 0.7 s after their own last
word. The transcript can run behind the signal, so the browser waits up to
0.25 s for words from before it. Words that come later still are dropped,
because they belong to a question that is already sent. The replay tests use
the recorded events of real calls (`tests/fixtures/voice-chat/`).

**The send route** takes `voiceCallId`. It stores the call with the user
message and adds an instruction for a short spoken reply, also when the
reply continues after an approval. A call that is closed, belongs to another
user or another chat only drops the mark: the question is always answered.
The same rule goes as a short reminder after the question, only in the
request to the model: at the end of a long system prompt alone it was
ignored in 6 of 8 first answers of Claude Haiku. Every spoken question of the
chat keeps its reminder in later requests. If only the last one had it, the
text of the previous question would change each time, the prompt cache would
never match, and the user would pay for the whole chat with each question.

**The reply** goes to the voice model sentence by sentence while it is
written. Code, tables, images and addresses are left out, and so is
everything after about 1,500 characters: they are on the screen.

**Interruptions.** The voice model stops speaking by itself. A new question
stops the reply that is still being written. A question that a correction
overtook before it was sent goes out together with the correction. When the
user says two words or more into a spoken answer and asks nothing new ("no
thanks, enough"), the rest of the reply is given to the voice as silent
context. Words before the answer starts change nothing, or a "thank you" to
"let me check" would silence it. A single word is a sign of listening: it
changes nothing either, and what the voice says after it is still the answer
and never small talk. As a second guard, a reply of four words or more that
shares 60% of its words with the text given to the voice is that answer, so
it is not saved again.

**Approvals** are only given on the screen. The voice says that one is
waiting; a spoken yes approves nothing.

**The heard sound.** In the recorded calls the signal came 0.9 s after the
end of speech and the voice 0.8 s after the signal. A soft tone of 0.22 s at
the signal tells the user that they were heard.

## On the screen

**The start button** sits next to the dictation button. It shows when the
flag is active and the composer is empty and idle. The first call for each
provider asks for an accepted notice; without a key the notice links to the
API keys page.

**During a call** the bar replaces the message box: the state, the sound
level, the time, the cost so far, the voice, and the buttons to stop the
answer, mute and end. The text the user had typed comes back after the call.

**One call for the whole app.** `useVoiceCall` holds the call outside the
components, because the first question of a new chat moves the user from
`/chats/new` to the page of the chat. Each chat page gives itself to the
call with `bindChat`. The call waits up to 20 s for the page of the chat it
created. When the user opens any other chat, it ends at once, and on any other
page after 2 s. A call keeps the slug of its own chat (`chatSlug`): its small
talk and its cost go there, never to the chat that is on the screen.
The composer hides when a chat is not scrolled to the end, but never during
a call: End and Mute must stay in reach.

**An end before the call has started.** While the browser asks for the
microphone, End or another page cancels the start. After that the start
request may already be on its way: the browser hangs up as soon as its answer
brings the id. A tab that closes in this second or two cannot do that. Then
the row stays open, and the user's next call replaces it and hangs it up.

**The start of a new chat.** The browser creates the chat with the normal
route, and the chat page then sends its first question with `voiceCallId`.

**Small talk** is saved in the silence after it, so that the next question
does not wait for it, and only when the chat model is not answering. After a
refusal it is sent up to five more times, also after the user has opened
another chat. It is dropped in two cases: small talk before the first question
of a new chat, because no chat exists yet, and small talk that is not saved
yet when the tab closes. The chat shows the pairs without a reload. A
reopened chat skips them when it looks for the model of the last reply
(`app/utils/last-reply-model.ts`), because no chat model wrote them. A
branched chat keeps the texts and drops the mark of the call.

**iPhone.** The installed app loses the microphone in the background, so the
call is muted when the app is hidden and ends after 30 s. The screen stays
awake during a call through the wake lock that running replies use too.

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

**Samples.** Each voice has one line in English and one in Ukrainian in
`public/voice-chat/samples/<model>/<voice>-<en|uk>.mp3`: "Hi! Ask me
anything, and I'll answer you out loud." They are recordings of the voices
themselves, so listening costs the user nothing. `samples.spec.ts` fails when
a voice of the catalog has no file. For a new voice, open a GPT-Live session
with it, let it say the line through `session.instructions.append`, record
the remote track, then cut the silence and level the sound with ffmpeg
(`silenceremove`, `loudnorm=I=-18:TP=-2`, mono, 24 kHz, 48 kbit/s). The
session needs UDP: it works in Google Chrome on a GitHub Actions runner, not
in a cloud session. The microphone track must carry a very quiet constant
signal, because in full silence the provider refuses the instruction.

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

The cost of all calls of a chat is in its total: in the chat panel (with its
own badge), in "Chat total" of the message menu, in `/cost` and in
`get_chat_cost`. The end route returns the new sum, so the menu is right
without a reload. `/stats` counts the calls of the period with their time and
cost. A shared chat never shows what the owner's calls cost. MCP neither
shows nor changes the voice setting while the flag is internal.

## Logging

`attributes.voiceChat`: action, outcome, provider, gateway, model, seed message
count, latency, seconds, cost, turn counts and error codes. Never the session
description, the text, the voice choice or a provider message.

The seconds and the cost are the totals of the call so far. Take the largest
value for each path (it holds the id of the call) and never add the events up.
A call whose tab was lost has no `end` event, so its last `usage` event counts.
The Axiom dashboard is
[Besidka · Voice chats and deep research](https://app.axiom.co/besidka-tnqd/dashboards/uid/besidka-voice-research).

## Deletion

`voice_calls` has no foreign key. `deleteChat`, the bulk delete and
`purgeUserData` delete the rows. See `docs/d1-restore-reconciliation.md` for
a restore.

## Not built yet

- The notice about the new legal texts. The change that opens the flag to
  users must add it (`docs/legal.md`, "Voice chats (BES-702): decisions")
- Gemini Live (BES-703), and the turn-based chain for other keys (BES-704)
