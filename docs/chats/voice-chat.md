# Voice chat (two-way)

Voice chat lets the user talk with the chat model out loud (BES-702, parent
BES-16). It is not dictation: `docs/chats/voice-input.md` covers speech that
becomes text in the composer.

**State:** the server part, the browser part, the settings, the cost and the
public legal texts are built. The `voice-chat` flag is `releasedFeature` and on
for every account without a Labs opt-in (owner decision, 2027-01-02), like
dictation and read aloud. It spends the user's key, but only after a press of
the start button and, before the first call with a provider, an accepted notice
that the start route checks. Users turn it off in Labs. The notice
`2026-12-voice-chats` went out with the change that opened it.

## How it works

A live voice model listens and speaks, on the user's own key: GPT-Live 1.2
(OpenAI, the default), Gemini Live 1 (Google, BES-703), Grok Voice 3.0 (xAI,
BES-711) or GPT-Live 1.2 through Vercel AI Gateway (BES-711). The user picks
it in the model picker (Voice, then Voice chat) or in Preferences, together
with a female or male voice. Without a choice the call uses the model that the
site admin set as the default (BES-797), if the user has a key for it, else the
first provider with a key, in the order OpenAI, Google, xAI. A gateway model has
no default: it is used only when the user picked it. A picked model without a key never moves to
another provider. The voice model answers greetings and thanks itself and hands every question of
substance to the chat model picked in the model picker (owner decision,
2026-12-24). So the answer has the same model, tools, memory and history as a
typed message, and stays in the chat.

1. The browser posts the kind of connection of the picked model to the start
   route: a WebRTC offer (OpenAI, Google) or only `websocket` (xAI, Vercel).
2. The server creates the session, or a short-lived token for a socket, with
   the user's key and returns the provider's answer. The key never reaches
   the browser.
3. Audio flows between the browser and the provider. Besidka never sees it.
4. The voice model signals that a question needs the chat model. The browser
   sends that question through the normal send route and gives the reply back
   to be spoken.

OpenRouter has live voice too (BES-713). Cloudflare AI Gateway cannot be used:
its live session needs the provider key and the Cloudflare token in the
browser. Anthropic and Moonshot AI have no voice API. A direct key never goes
through a gateway.

**Route.** A model has a `provider` (whose model it is) and sometimes a
`gateway`. `getVoiceChatRoute` gives the gateway or the provider: whose key is
used, whose notice the user accepted, which code speaks the protocol. The page
sends the id of the model whose protocol it speaks. When the user changed the
model in another tab, the start route answers 409 `voice-chat-model-changed`
before it spends anything.

A gateway model never starts on its own, so a user whose only key is one of a
gateway has no model yet. `findVoiceChatModelToPick` names the one to pick, in
the chat and in Preferences.

## Files

| Area | Files |
|---|---|
| Catalog | `shared/utils/voice-chat-models.ts` (curated by hand: price, voices). Not in `providers/*.ts`, because that catalog is inlined into the runtime config of every page |
| Shared rules | `shared/utils/voice-chat.ts`: limits, zod schemas, model and voice choice, settings merge, seconds and cost. Types in `shared/types/voice-chat.d.ts` |
| Table | `server/db/schemas/voice-calls.ts`, `messages.voice_call_id`, `user_settings.voice_chat` |
| Routes | `server/api/v1/voice-chat/calls/` |
| Browser | `app/utils/voice-chat/`: `transport.ts` (the interface of a provider), `transports.ts` (picks one by route), `webrtc-session.ts` and `websocket-session.ts` (the two kinds of connection), `openai-live.ts`, `google-live.ts`, `xai-voice.ts` and `vercel-live.ts` (the events of each), `chained.ts`, `echo.ts`, `spoken-notices.ts`, `spoken-words.ts` and `decode-speech.ts` (without a live voice model), `pcm.ts`, `pcm-capture.ts` and `pcm-player.ts` (the sound of a socket), `silence-watch.ts` (standby where the provider has none), `bridge.ts` (what the user said becomes a question or small talk), `call.ts` (the rules of a call), `pause-filler.ts` and `progress.ts` (what the voice says while the user waits), `heard-sound.ts`, and `shared/utils/speech-text.ts` (Markdown to spoken sentences, also for [read aloud](read-aloud.md)) |
| Screen | `app/composables/voice-call.ts` (the one call of the app), `app/composables/chained-voice-chat.ts` (the two models without a live one), `app/components/ChatInput/VoiceCall/` (start button, bar, notice), `app/components/Settings/VoiceChat.vue`, `app/components/Settings/VoiceChatVoice.vue` (the voice select with its sample, shared with the model picker), `app/components/ChatInput/ModelsTrigger/VoiceChatModelList.vue` |
| Server helpers | `server/utils/voice-chat/`: `send.ts` (the mark and the spoken style in the send route), `route.ts` (common checks), `calls.ts` (rows, hang up, cleanup), `turns.ts`, `seed.ts`, `instructions.ts`, `sessions.ts` (picks the provider), `openai-live.ts`, `google-live.ts`, `xai-voice.ts`, `vercel-live.ts`, `provider-request.ts`, `provider-errors.ts`, `settings.ts` |

## Routes

All of them check, in this order: same site, session, flag, rate limit.
Every response is `private, no-store`.

| Route | What it does |
|---|---|
| `POST /api/v1/voice-chat/calls` | Starts a call. Then checks the body, the legal consent, the model and its key, the accepted provider notice, the chat owner and the Google data guard. Only then it closes an older open call, claims the row and creates the paid session |
| `POST .../calls/:id/usage` | Stores the seconds and tokens of a running call. The browser ends its call when the answer says that the call has ended, because another one replaced it |
| `POST .../calls/:id/end` | Stores the final seconds and the reason, and hangs up at the provider in case the browser could not. Safe to repeat: the first reason stays |
| `POST .../calls/:id/speech` | Speaks one text of a call without a live voice model |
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

**Pauses.** While the user waits for the chat model, the voice says how the
work goes (BES-722, owner decision, 2026-12-25). `pause-filler.ts` decides
when, `progress.ts` what:

- 1.2 s after the question a short lead-in, "one second, let me look that up".
  GPT-Live says one by itself, and Gemini often does before it passes the
  question on. Then the app adds none.
- After that an update in the silence: after 5 s when there is a new step or
  number, after 8 s in any case, half as often after two minutes. The seconds
  count from the last word of the voice.
- An update names the kind of step and counts: searches, pages found, slides or
  pages of a document written, images, code runs. The voice model words it in
  the language of the talk. It never gets a query, a name or a result. With
  nothing to count the note forbids numbers: asked for one "if there is one",
  Gemini made up "hundreds of thousands of records".
- Nothing is said while the user speaks, while an approval waits, after the
  user has stopped the answer, and once the rest of the answer is only for the
  screen.
- An update is no answer: it is never saved, and the first words of the answer
  go before a waiting one.
- Words of the user during an update never drop the answer, also when the
  answer has just come. Only an answer that is being spoken can be interrupted.
  Grok and Gemini know which text they speak (`VoiceTextKind`). GPT-Live does
  not say it, so `guessVoiceKind` compares its words with the answer.
- The same goes for the silence after a first sentence, later than 2 s after
  the voice. So "stop, that is enough" said there does not stop the answer
  either: the stop button does.
- OpenAI and xAI report an opened page as one more search. `getSearchKind`
  tells them apart, so the numbers are right.
- Grok gets an update as `response.create`, which xAI does not bill as a text.
  GPT-Live gets it like any text of the answer. Gemini gets it as an app note:
  the first one is the result of the function call, marked "not ready yet", as
  Gemini at times answered by itself without the mark, and the answer comes
  later in text turns.

**Interruptions.** The voice model stops speaking by itself. A new question
stops the reply that is still being written. A question that a correction
overtook before it was sent goes out together with the correction. When the
user says two words or more into a spoken answer and asks nothing new ("no
thanks, enough"), the rest of the reply is given to the voice as silent
context. Words before the answer starts change nothing, or a "thank you" to
"let me check" would silence it. Neither do words that start more than two
seconds after the voice, or an "okay, I am waiting" after a first sentence
would silence the rest (BES-728). A single word is a sign of listening: it
changes nothing either, and what the voice says after it is still the answer
and never small talk. As a second guard, a reply of four words or more that
shares 60% of its words with the text given to the voice is that answer, so
it is not saved again.

**Approvals** are only given on the screen. The voice says that one is
waiting; a spoken yes approves nothing.

**The heard sound.** In the recorded calls the signal came 0.9 s after the
end of speech and the voice 0.8 s after the signal. A soft tone of 0.22 s at
the signal tells the user that they were heard.

## Gemini Live

Gemini takes text in a different way, so `google-live.ts` translates. The
rules come from test calls on 2026-12-25 with a recorded voice.

- **Bytes.** The data channel carries JSON as bytes, where OpenAI sends text.
- **The question** is a function call, `ask_besidka`. The transcript of the
  user comes once, before the call, and is the question. The model's own
  wording is used only when no words came.
- **The answer.** The first sentences are the result of that call. All later
  text goes in as text turns that start with `[ANSWER]`, one at a time, each
  after `interaction.status_update` says `idle`. Gemini reads them word for
  word. What did not work: a placeholder result (it apologizes and calls
  again), text turns without a result (it waits or invents an answer).
- **`[APP NOTE]`** marks an instruction, such as "a permission waits on the
  screen".
- **A newer question** first closes the old call with a note, or Gemini stays
  stuck in it. The Stop button does the same: without a result Gemini passes
  on no other question. Gemini often says a sentence after such a note, so the
  call plays and saves nothing of the voice until the user speaks again. This
  holds for every provider.
- **A repeated call.** Gemini can call the function again although the user said
  nothing new. A running answer goes on under the new call. A stopped one stays
  stopped: the call gets a note and no question reaches the chat model.
- **Two channels.** The page opens the channel `events`, and Google sends its
  events on one that it opens itself (`datachannel`). The app reads both and
  writes to the newest open one, like Google's own client.
- **Interruptions.** Gemini stops for any sound. After a single word the
  transport reads on from the sentence that was cut. After two words or more
  the call drops the rest (`dropSpeech`).
- **Silent context** does not exist: Gemini would answer it. So the rest of an
  interrupted answer is not sent.
- **A printed call.** Gemini sometimes writes `<function_call` as text. The
  transport then asks with the words of the user.
- **The transcript of the voice runs ahead of the sound**, so the transport
  reports speech every half second until the transcript stops.
- **Time.** The events carry no times, so arrival times are used.
- **Limits.** Google asks for a new connection to the same interaction with
  `requires_reconnection`. The app does not make one: it ends the call. There is no request that ends a session from the server; a session
  without a client ends by itself and bills no time.

The key stays on the server. The offer goes to Google with a token of this one
session, so the connection cannot change the instructions, the voice or the
function.

## Sound over a socket

xAI and Vercel offer browsers a WebSocket only, so the app does what WebRTC
does by itself:

- **Out.** An AudioWorklet reads the microphone, and the sound goes out as
  16-bit mono PCM at 24 kHz in small pieces. A mute sends silence.
- **In.** Each piece is planned right after the one before it on the clock of
  the `AudioContext`, and leaves through a hidden `audio` element, so that the
  echo cancellation of the browser knows the sound.
- **Interruptions.** The player drops what it has not played yet. This matters
  for Grok, which sends seconds of sound at once.
- **Silence.** A silent source feeds the stream all the time. WebKit stops a
  stream that has no source, and an iPhone then plays a loud buzz after an
  interruption until the voice speaks again (BES-723,
  [WebKit bug 275656](https://bugs.webkit.org/show_bug.cgi?id=275656)).
- **Opening.** The server returns the address, the subprotocols with the token
  and the first events. The browser sends those events as they are. Unlike
  with WebRTC, a user can change their own session with browser tools. That is
  harmless: it is their own key and their own chat, and the Google data check
  runs on the server before a token exists.
- **An end from the server is not possible**: there is no session id and no
  hang-up request. The socket closes with the tab.

## Grok Voice

Test calls on 2026-12-25 gave these rules (`xai-voice.ts`):

- **The question** is the function call `ask_besidka`, as with Gemini, and the
  final transcript of the user is the text.
- **The answer.** The result of the call is sent at once and says that the
  answer comes. Then each piece goes in as `force_message`, which Grok reads
  word for word. Notes go in as `response.create` with their own instructions.
- **The user speaks while the answer is on its way.** A `force_message` sent
  then replaces Grok's own reply, and with it the call with the new question.
  So the app waits for that reply first, for at most three seconds.
- **Each text costs $0.004**, so the last messages of the chat go into the
  instructions, answers are sent in larger pieces, and silent context is not
  sent.
- **Language.** `language_hint` takes the voice input language. xAI ignores a
  bare `es` and `pt`, so these get a region.
- **Errors.** A wrong key gets 400 with the cause only as a sentence, which
  repeats a part of the key. `provider-request.ts` turns it into a code and
  drops the sentence.
- **Grok reads the whole answer.** GPT-Live leaves out what the question did
  not ask for. The chat shows the whole answer with both.
- **Time.** xAI bills every minute of an open connection.

## Vercel AI Gateway

The gateway speaks the events of GPT-Live, so `vercel-live.ts` reuses the code
of `openai-live.ts`. Differences, from test calls on 2026-12-25:

- It refuses `wake_policy` and `idle_timeout_s`, so there is no standby at the
  provider. The browser counts the silence itself and ends the call after the
  same time. Every second costs the active price.
- The token is for one session and one model.
- `store: false` goes upstream. The gateway has no way to ask for zero data
  retention for a live session, so a chat with Google data cannot use it.

## Without a live voice model

A user whose keys have no live voice model talks through two other models
(BES-704): the dictation model writes the words down, the chat model answers and
the read aloud model, or a voice of the device, speaks. The code calls it
`chained`, the user sees "Dictation and read aloud".

**When.** `isChainedVoiceChatNext`: the user picked it, or picked nothing and no
key has a live voice model. A gateway key with a live model asks to pick that
model first. A picked live model that lost its key never moves here. It needs
three active flags: `voice-chat`, `voice-input` and `read-aloud`. The models are
the ones the user already picked for dictation and for reading aloud. It saves
`model: 'dictation-read-aloud'`, which is no entry of the catalog. A key of
Anthropic or Moonshot AI alone is not enough: neither has speech to text.

**The transport** (`chained.ts`) has the interface of the live ones, so `call.ts`
does not know the difference. The browser does what a live model does by itself:

- **The question.** `PhraseCutter` of dictation cuts the sound into phrases, and
  each goes to the dictation route with the id of the call. The question goes
  out after 1.2 s of silence, when all phrases are written down. There is no
  small talk: every word goes to the chat model.
- **The answer.** The first sentence is read alone, so the voice starts early.
  Later ones go together, up to 600 characters. The next sound is made only when
  less than 12 s are left, because sound that nobody hears still costs money.
- **Interruptions.** The voice pauses when the user speaks for 0.25 s. After two
  words or more it stops for good. After one word, a cough or an echo of the
  voice itself (`echo.ts`) it goes on from the same moment. `spoken-words.ts`
  counts the words, also in Chinese, Japanese or Thai, which have no spaces.
- **"Stop"** and its like in the languages of the notices do what the button
  does: the answer ends, on the screen too, and no question goes out.
- **A single word** is no question until the reply is done (`setReplyState`),
  or an "okay" during a web search would drop the answer.
- **A tool that waits for a tap.** A new question drops the reply and its card.
  So up to four words, such as "Yes, please go ahead", send nothing: the voice
  says again that the permission waits on the screen. A longer sentence is a new
  question.
- **The voice of the device** cannot be paused and is not removed from the
  microphone by the browser. So the microphone rests while it speaks, and the
  user stops it with the button.
- **Waiting.** One fixed sentence after 8 s, in the language of the question
  (`spoken-notices.ts`). Its sound is kept, so a repeat is free.
- **Failures.** A lost connection is tried once more. A refusal ends the call and
  shows the reason, with a link to the key when the key is the cause.
- **Another model picked during the call** ends it at the next phrase or part,
  also when another tab did it: each request names the model it expects. The
  notice named only the models of the start.
- **Another voice chat started** ends this one at the next phrase, part or usage
  report. There is no session at a provider to hang up, so the routes answer 410
  (`findRunningChainedCall`) before they call the provider.

**The server.** The start route checks both halves (`chained.ts` in
`server/utils/voice-chat/`) and opens no provider session.
`POST .../calls/:id/speech` speaks one text. It takes the text from the browser,
because the answer is not saved yet, so it works only for a running call of the
user. Both routes add their cost to `voice_calls.cost`, and the end route keeps
that sum. The seconds are the length of the call.

**Notices.** The first-use notice names who hears and who speaks. It saves
`chained` in `noticeAckProviders`, and the acknowledgements of dictation and of
read aloud. A user who accepted only those two is asked: they say nothing about
an open microphone. A company that is new to the user brings the notice back.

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
yet when the tab closes. The chat shows the pairs without a reload and scrolls
to them, as after a send. It does not scroll when the pairs had to wait for a
reply of the chat model: then that reply stays in view. A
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
- Later in the call, the replies of the chat model, to speak them, and short
  notes on the progress while the user waits: kinds of steps and counts.

`store: false` asks OpenAI, Google and Vercel to keep no recording. xAI has no
such option: it keeps API data for 30 days, unless the user's team has zero
data retention. With GPT-Live directly the browser may send only five client
events; with Gemini the token fixes the session. Neither can change the
instructions or the voice. For a socket see "Sound over a socket".

**Google data.** The voice provider is a recipient like the chat model, so
`assertGoogleDataRecipient` checks it at the start of a call and again with
each spoken question, also when a reply goes on after an approval during the
call. OpenAI and xAI on the user's key are allowed. Gemini is allowed only with a
key the user confirmed as paid. Vercel AI Gateway is refused, because a live
session cannot ask for zero data retention. In a call whose voice may not get the data, no
Google tool is offered, and the chat says why
(`voice_may_not_receive_google_data`).

## Settings

`user_settings.voice_chat`: `model`, `presentation` (`feminine` or
`masculine`), `voices` (one voice for each provider and presentation) and
`noticeAckProviders`. A switch between female and male, or between
providers, keeps the voice picked under each. A retired voice falls back to
the default of the same presentation: Gleam or Meridian for GPT-Live, Kore or
Puck for Gemini, Eve or Leo for Grok. The two routes of GPT-Live share one
choice of voice. The presentation comes from the provider: OpenAI's voice
table (`marin` has none there) and Google's voices API (`pulcherrima` is not
in it), so those two are not offered. Two Gemini voices are made for
Ukrainian, no GPT-Live voice is. A new choice applies from the next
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
signal, because in full silence the provider refuses the instruction. A Gemini
voice records over a WebSocket, which works in a cloud session: ask it to read
a line marked `[READ ALOUD]`, or it answers the line instead of reading it.

## Seconds and cost

GPT-Live 1.2 costs $0.05 for a minute of active time and $0.02 for a minute
of standby, and the start of a session costs 15 seconds. A muted microphone
still counts as active. The session goes to standby after 60 seconds without
speech. The browser must end the call after 5 minutes of standby or 30
minutes in total (`limits` in the start response).

Gemini Live 1 bills tokens: for a million, $3 for sound in, $12 for sound out,
$0.75 for text in and $4.50 for text out with thinking; cached input is
cheaper. A 40 s test call cost $0.026, so the settings show "about $0.03 to
$0.08 a minute". It has no standby; the browser counts one after 60 s without
speech.

Grok Voice 3.0 costs $0.08 for a minute and $0.004 for each text sent to it
during the call. xAI counts one for each `conversation.item.create`. Whether a
`force_message` counts is not documented, so the estimate counts every one and
can be a little too high. GPT-Live through Vercel costs $0.05 for a minute,
silence included.

The browser reports seconds from the provider's usage events. The server
never lets them go down or pass the time since the start, and it computes the
cost from the catalog. Token counts never go down either. The figures are for display and
statistics; the provider bills the user, not Besidka.

The cost of all calls of a chat is in its total: in the chat panel (with its
own badge), in "Chat total" of the message menu, in `/cost` and in
`get_chat_cost`. The end route returns the new sum, so the menu is right
without a reload. `/stats` counts the calls of the period with their time and
cost. A shared chat never shows what the owner's calls cost. MCP neither
shows nor changes the voice setting.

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

- OpenRouter (BES-713)
