---
title: BYOK AI chat app for GPT, Claude and Gemini
benefits:
  - icon: lucide:piggy-bank
    title: Stop paying for days you don't chat
    body: No flat monthly fee means a quiet week costs you nothing. You pay the AI provider only for the messages you send, at its published rates.
  - icon: lucide:lock-open
    title: Your history is not tied to a plan
    body: Your chats are stored in Besidka's database, scoped to your account, and do not depend on a subscription. Self-host to keep them in your own Cloudflare account.
  - icon: lucide:shuffle
    title: Pick the best model for each job
    body: Claude Opus for hard reasoning, GPT-6.2 Sol for creative work, Gemini Flash for quick drafts, DeepSeek or Qwen for high-volume tasks. Switch between providers in the same interface.
carousel:
  - src: /carousel/any-model.webp
    alt: Besidka on desktop and on a phone, labeled desktop and mobile, installable PWA and push notifications, with a push notification saying the response is ready.
    caption: Desktop and mobile, installable PWA, push notifications
  - src: /carousel/dark-theme.webp
    alt: Besidka in dark theme on a desktop chat comparing D1 and Postgres and on a phone showing a Vue composable answer.
    caption: Light or dark theme, desktop and phone
  - src: /carousel/cost-per-answer.webp
    alt: Message menu showing the model, provider, output tokens and the cost of the message, up to that message and for the whole chat.
    caption: Model, tokens and cost on every answer
  - src: /carousel/providers.webp
    alt: API keys settings listing seven direct providers, Anthropic, Google AI Studio, OpenAI, xAI, DeepSeek, Moonshot AI and Qwen, each with its logo and a saved key.
    caption: Your own keys for seven providers
  - src: /carousel/gateways.webp
    alt: Model picker switched to OpenRouter, listing Anthropic models available through the gateway, next to Cloudflare AI Gateway and Vercel AI Gateway.
    caption: "Optional gateways: OpenRouter, Vercel, Cloudflare"
  - src: /carousel/reasoning.webp
    alt: An answer with its reasoning steps expanded and a Reasoning High tile in the chat input, next to the tools menu open on its Reasoning section with High selected.
    caption: Reasoning steps and effort
  - src: /carousel/web-search-prices.webp
    alt: Search provider settings with prices per 1,000 searches for Brave, Exa Lite, Auto and Deep, and the built-in search of Gemini, Anthropic, OpenAI, DeepSeek, xAI, Kimi and Qwen.
    caption: Web search providers and their prices
  - src: /carousel/exa-search-levels.webp
    alt: The chat tools menu with Web search set to Exa and its depth row, Lite $4/1k, Auto $7/1k and Deep $12/1k with Deep active, next to the message info cards for a Lite answer (~$0.004) and a Deep answer (~$0.012).
    caption: Pick Lite, Auto or Deep for Exa web search, and see what each answer cost
  - src: /carousel/research.webp
    alt: The start card of a deep research run with Claude Haiku 5.5, with a choice of 60, 120 or 200 sources, a choice of Exa, Brave Search or built-in search, the reasoning level, an estimated cost of $0.09 to $0.17 and a cost limit of $0.20.
    caption: Deep research with any model, sources and cost limit you set
  - src: /carousel/deep-research.webp
    alt: A deep research report from Gemini Deep Research with its trace of searches and pages read.
    caption: Google's Deep Research agent with the full trace
  - src: /carousel/voice-input.webp
    alt: Voice input on a desktop and on a phone, with the message box in the Listening state, a moving waveform and a Stop button, while the dictated text "Plan a three-day trip to Lisbon in May. I love food markets and quiet museums" appears phrase by phrase.
    caption: Dictate your message on your own key
  - src: /carousel/voice-chat.webp
    alt: A voice chat on a desktop and on a phone. The question and the answer about one day in Lisbon stand in the chat as text, and the call bar shows Speaking, a moving waveform, the time, the estimated cost of about $0.02, the voice name Gleam and buttons to stop, mute and end the voice chat.
    caption: Talk with the model you picked and hear the answer
  - src: /carousel/read-aloud.webp
    alt: A chat on a desktop and on a phone where the answer about sourdough bread is read aloud. A small player above the message box shows Reading aloud, the voice name Kore, the estimated cost of about $0.003 and buttons to pause and stop.
    caption: Have a reply read to you, free or with an AI voice
  - src: /carousel/image-generation.webp
    alt: A chat where Nano Banana 2 generated a flat illustration of a sunset over pink mountains, with an Image generation tile above the message box.
    caption: Image generation in the chat
  - src: /carousel/documents.webp
    alt: A chat answer with a Weekly Sales Report document card for a Word file, with Preview, Download and Save to Google Drive buttons, next to the side panel previewing the report with its summary and the table of daily totals.
    caption: PDF, Word, Excel and PowerPoint from a chat
  - src: /carousel/artifacts.webp
    alt: A chat where the model built a Solar System Quiz as an HTML artifact, shown as a card in the chat and open in the side panel with Preview and Code tabs, a version switcher and the first question answered.
    caption: "Interactive artifacts: quizzes, charts, small apps"
  - src: /carousel/code-and-diagrams.webp
    alt: A light-theme chat answer with a syntax-highlighted TypeScript snippet and a rendered sequence diagram of a Worker reading from KV and falling back to D1, with buttons to edit, enlarge, download and copy the diagram.
    caption: Highlighted code and rendered diagrams
  - src: /carousel/code-execution.webp
    alt: A chat where the model ran Python in a sandbox to simulate 10,000 rolls of two dice, with the saved bar chart in the reply and the side panel showing the code and its output.
    caption: Run code in a sandbox, charts saved to your files
  - src: /carousel/projects.webp
    alt: A project page with the choice of how Besidka uses the project knowledge, Auto, Always include everything or Always search, above two notes and a text file, next to the Project memory card with entries grouped as Essentials, Areas and Topics.
    caption: Projects with memory, files and notes
  - src: /carousel/memory.webp
    alt: The Memory page with Use memory on, Generate memory from chats off and Search and reference chats on, next to What Besidka remembers with a Tell Besidka what to remember or change box and entries grouped as You and Topics.
    caption: Profile memory you can read, edit and delete
  - src: /carousel/chat-search.webp
    alt: A chat answer with a Searched your chats step listing two earlier chats with their dates, and the answer built from what they said.
    caption: Search your past chats, with links to the sources
  - src: /carousel/file-manager.webp
    alt: File manager listing uploaded files with type, size, date added and expiry, under tabs for Uploaded, Generated by AI, Projects and Google Drive, with the storage used at the top.
    caption: File manager with project and Google Drive files
  - src: /carousel/google-drive.webp
    alt: A chat message with two Google Drive files attached, Project plan and Q4 budget, followed by the steps Listed Google Drive files and Read a file from Google Drive and a short summary of the plan.
    caption: Pick files from Google Drive, copied into the chat only when you choose them
  - src: /carousel/connectors.webp
    alt: The Connectors page with a Trip Notes server connected and the tool settings panel open, listing List notes as a read-only tool set to Always allow, and one write tool that needs approval.
    caption: Your own MCP servers, with approval for every change
  - src: /carousel/skills.webp
    alt: A chat message that starts with a simple-english skill chip, followed by an Applied skill step and the answer rewritten in plain English.
    caption: Agent Skills on any model, run with a /command
  - src: /carousel/smart-checks.webp
    alt: The TypeSafe AI card of the API keys page with a saved key and its list of checks, Memory checks and Auto web search switched on, next to the chat tools menu with Web search set to Built-in and the Auto toggle on, explaining that TypeSafe AI decides per message whether a web search is needed.
    caption: Optional smart checks on your own TypeSafe AI key
  - src: /carousel/shared-chats.webp
    alt: A shared Besidka chat open at besidka.com/shared, readable without an account, with a button to add it to your own chats.
    caption: Share a chat, no account needed to read it
comparison:
  caption: How Besidka compares to popular AI chat subscriptions
  columns:
    - Besidka
    - ChatGPT
    - Gemini
    - Claude
    - T3 Chat
  moreLabel: Voice, memory, files and more
  rows:
    - label: Monthly fee, US list price
      values:
        - Free
        - Go $8, Plus $20
        - Plus $4.99, Pro $19.99
        - $17–20
        - Not listed by T3
    - label: Pay only for what you use
      values:
        - yes
        - no
        - no
        - no
        - no
    - label: Per-message cost breakdown
      values:
        - yes
        - no
        - no
        - no
        - Not listed by T3
    - label: Open source
      values:
        - yes
        - no
        - no
        - no
        - no
    - label: Self-hostable
      values:
        - yes
        - no
        - no
        - no
        - no
    - label: Multi-provider models
      values:
        - yes
        - no
        - no
        - no
        - yes
    - label: Bring your own keys
      values:
        - Required
        - no
        - no
        - no
        - Yes, limits not public
    - label: Deep research on models from several companies
      values:
        - yes
        - no
        - no
        - no
        - Not listed by T3
    - label: Route through your own AI gateway (BYOK)
      group: Keys, search and research
      values:
        - yes
        - no
        - no
        - no
        - Not listed by T3
    - label: Bring your own search key (Brave / Exa)
      group: Keys, search and research
      values:
        - yes
        - no
        - no
        - no
        - Not listed by T3
    - label: Deep research
      group: Keys, search and research
      values:
        - yes
        - Yes, limited on Go
        - yes
        - yes
        - Not listed by T3
    - label: Voice input (dictation)
      group: Voice
      values:
        - Yes, on your own key
        - yes
        - yes
        - yes
        - Not listed by T3
    - label: Voice chats (talk and hear the answer)
      group: Voice
      values:
        - Yes, on your own key
        - yes
        - Yes, in the mobile app
        - yes
        - Not listed by T3
    - label: Written replies read aloud
      group: Voice
      values:
        - Yes, by your device or on your own key
        - yes
        - yes
        - Not listed by Anthropic
        - Not listed by T3
    - label: Image generation
      group: Images, files and apps
      values:
        - yes
        - yes
        - yes
        - no
        - Not listed by T3
    - label: PDF, Word, Excel and PowerPoint files from a chat
      group: Images, files and apps
      values:
        - yes
        - Not listed by OpenAI
        - Yes, PDF, Word and Excel; PowerPoint only in Tasks
        - yes
        - Not listed by T3
    - label: Interactive apps built in a chat
      group: Images, files and apps
      values:
        - yes
        - Yes, ChatGPT Sites on Plus or Pro
        - Yes, Canvas with app preview
        - Yes, Artifacts
        - Not listed by T3
    - label: Run code in a sandbox
      group: Images, files and apps
      values:
        - Yes, opt-in, on your provider key
        - yes
        - Not listed by Google
        - yes
        - Not listed by T3
    - label: Projects with their own files and memory
      group: Projects, memory and past chats
      values:
        - yes
        - yes
        - Yes, notebooks and skills with files
        - yes
        - Not listed by T3
    - label: Memory you can read, edit and delete
      group: Projects, memory and past chats
      values:
        - yes
        - Yes, controls vary by plan
        - Yes, US only, Google AI plan needed
        - yes
        - Not listed by T3
    - label: Search your past chats from a new chat
      group: Projects, memory and past chats
      values:
        - yes
        - yes
        - yes
        - yes
        - Not listed by T3
    - label: Keep one chat out of memory but in your history
      group: Projects, memory and past chats
      values:
        - yes
        - No, a temporary chat is left out of history
        - No, a temporary chat is left out of history
        - yes
        - Not listed by T3
    - label: Google Drive, Gmail and Calendar in a chat
      group: Connections and sharing
      values:
        - Yes, Drive files you pick; Gmail and Calendar need your own Google client
        - Yes, on Plus, not listed for Go
        - Yes, via Connected apps
        - yes
        - Not listed by T3
    - label: Connect your own MCP servers
      group: Connections and sharing
      values:
        - yes
        - Not listed by OpenAI
        - Yes, US only, personal accounts, web
        - yes
        - Not listed by T3
    - label: Skills loaded on demand
      group: Connections and sharing
      values:
        - yes
        - Not listed by OpenAI
        - yes
        - yes
        - Not listed by T3
    - label: Optional extra checks on your own key (TypeSafe AI)
      group: Connections and sharing
      values:
        - yes
        - no
        - no
        - no
        - Not listed by T3
    - label: Shareable chat links
      group: Connections and sharing
      values:
        - yes
        - Yes, link + branch, no access controls
        - Yes, link + branch, no access controls
        - Yes, link or email invite, view-only
        - Not listed by T3
  note: Besidka is free; you pay the AI provider for what you use. A casual user sending around 100 messages a month uses roughly 50 k input and 50 k output tokens. At Claude Sonnet 5.6's API rates ($2 input / $10 output per million tokens) that is about $0.60; on Claude Opus 5.6 ($4 / $20) about $1.20. Sending 1,000 messages a month lands near $6 on Sonnet 5.6 or $12 on Opus 5.6. Long chats resend earlier messages as input, so real input counts run higher, and prompt caching bills those repeated tokens at a discount.
  method: ChatGPT means the Go and Plus plans, Gemini means Google AI Plus and Google AI Pro, and Claude means Claude Pro. Web search, image generation, voice input, voice chats, AI voices that read replies and deep research are billed separately at the provider's published rates. There is no Besidka markup. Subscription prices are US list prices. The subscription apps bundle features and limits Besidka does not copy, and the free tiers of ChatGPT and Gemini cover plain text chat at no cost.
  priceDate: "2026-11-30"
  sources:
    - label: ChatGPT Go
      url: https://help.openai.com/en/articles/11989085-what-is-chatgpt-go
    - label: ChatGPT Go launch
      url: https://openai.com/index/introducing-chatgpt-go/
    - label: ChatGPT Plus
      url: https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus
    - label: ChatGPT plan features
      url: https://chatgpt.com/pricing
    - label: ChatGPT Free
      url: https://help.openai.com/en/articles/9275245-chatgpt-free-tier-faq
    - label: ChatGPT images
      url: https://help.openai.com/en/articles/11084440-images-in-chatgpt
    - label: ChatGPT uploads
      url: https://help.openai.com/en/articles/8555545-file-uploads-faq
    - label: ChatGPT sharing
      url: https://help.openai.com/en/articles/7925741-chatgpt-shared-links-faq
    - label: ChatGPT chat history and branching
      url: https://help.openai.com/en/articles/10056348-how-do-i-search-my-chat-history-in-chatgpt
    - label: ChatGPT memory
      url: https://help.openai.com/en/articles/8590148-memory-in-chatgpt
    - label: ChatGPT projects
      url: https://help.openai.com/en/articles/10169521-using-projects-in-chatgpt
    - label: ChatGPT Temporary Chat
      url: https://help.openai.com/en/articles/8914046-temporary-chat-in-chatgpt
    - label: ChatGPT Live Dictation
      url: https://help.openai.com/en/articles/6825453-chatgpt-release-notes
    - label: ChatGPT Voice
      url: https://help.openai.com/en/articles/20001274-chatgpt-voice
    - label: ChatGPT deep research
      url: https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt
    - label: ChatGPT data analysis
      url: https://help.openai.com/en/articles/8437071-data-analysis-with-chatgpt
    - label: ChatGPT Sites
      url: https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
    - label: ChatGPT release notes
      url: https://help.openai.com/en/articles/6825453-chatgpt-release-notes
    - label: ChatGPT Library
      url: https://help.openai.com/en/articles/20001052-using-library-to-manage-files-in-chatgpt
    - label: ChatGPT Work files
      url: https://help.openai.com/en/articles/20001278-creating-and-editing-documents-spreadsheets-and-presentations-with-chatgpt-work
    - label: ChatGPT custom MCP servers
      url: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
    - label: ChatGPT Skills
      url: https://help.openai.com/en/articles/20001066-skills-in-chatgpt
    - label: Google AI plans
      url: https://gemini.google/us/subscriptions/?hl=en
    - label: Gemini feature availability
      url: https://support.google.com/gemini/answer/16275805
    - label: Gemini deep research
      url: https://support.google.com/gemini/answer/15719111
    - label: Gemini models by plan
      url: https://support.google.com/gemini/answer/18648722
    - label: Gemini shared links
      url: https://support.google.com/gemini/answer/13743730
    - label: Gemini personal context
      url: https://support.google.com/gemini/answer/16598625
    - label: Gemini past chats
      url: https://support.google.com/gemini/answer/16598469
    - label: Gemini notebooks
      url: https://support.google.com/gemini/answer/16972047
    - label: Gemini skills
      url: https://support.google.com/gemini/answer/17094296
    - label: Gemini temporary chats
      url: https://support.google.com/gemini/answer/13275745
    - label: Gemini Canvas
      url: https://support.google.com/gemini/answer/16047321
    - label: Gemini file generation
      url: https://support.google.com/gemini/answer/17094507
    - label: Gemini custom MCP apps
      url: https://support.google.com/gemini/answer/17209137
    - label: Gemini connected apps
      url: https://support.google.com/gemini/answer/15229592
    - label: Gemini app voice input (mobile)
      url: https://support.google.com/gemini/answer/14554984
    - label: Gemini mic in the prompt field (web)
      url: https://support.google.com/gemini/answer/15984485?co=GENIE.Platform%3DDesktop
    - label: Gemini app on Mac (speak to any window)
      url: https://support.google.com/gemini/answer/17011627
    - label: Gemini Live
      url: https://support.google.com/gemini/answer/15274899
    - label: Gemini voice for Listen
      url: https://support.google.com/gemini/answer/15277943
    - label: Claude pricing
      url: https://claude.com/pricing
    - label: Claude Pro plan
      url: https://support.claude.com/en/articles/8325606
    - label: Claude images
      url: https://support.claude.com/en/articles/9002504-can-claude-produce-images
    - label: Claude public links
      url: https://support.claude.com/en/articles/16762437-public-links-for-shared-chats
    - label: Claude private sharing
      url: https://support.claude.com/en/articles/16762496-share-a-chat-with-specific-people
    - label: Claude dictation
      url: https://academy.claude.com/tutorials/how-to-choose-between-voice-mode-and-dictation
    - label: Claude dictation plans
      url: https://support.claude.com/en/articles/10065434-use-dictation-on-claude-mobile
    - label: Claude voice mode
      url: https://support.claude.com/en/articles/11101966-use-voice-mode
    - label: Claude Research
      url: https://support.claude.com/en/articles/11088861-use-research-on-claude
    - label: Claude memory and chat search
      url: https://support.claude.com/en/articles/11817273
    - label: Claude projects
      url: https://support.claude.com/en/articles/9519177
    - label: Claude incognito and memory off
      url: https://support.claude.com/en/articles/12260368
    - label: Claude artifacts
      url: https://support.claude.com/en/articles/17153992
    - label: Claude file creation and code execution
      url: https://support.claude.com/en/articles/12111783
    - label: Claude custom connectors
      url: https://support.claude.com/en/articles/11175166
    - label: Claude Google integrations
      url: https://support.claude.com/en/articles/10166901
    - label: Claude skills
      url: https://support.claude.com/en/articles/12512176
    - label: T3 Chat FAQ
      url: https://t3.chat/faq
    - label: T3 Chat terms
      url: https://t3.chat/terms-of-service
    - label: T3 Chat privacy policy
      url: https://t3.chat/privacy-policy
description: Open-source BYOK AI chat app. Use GPT, Claude and Gemini with your own API key, see the price of every message, no subscription. Start free with Gemini.
faqs:
  - question: What does BYOK mean?
    answer: BYOK stands for "Bring Your Own Key." Instead of paying Besidka a monthly subscription, you connect your own API key from an AI provider (Anthropic, OpenAI, Google AI Studio, xAI, DeepSeek, Moonshot AI or Qwen) or from an AI gateway such as Vercel AI Gateway, Cloudflare AI Gateway or OpenRouter. You pay the provider or gateway at its published rates. Besidka adds no markup.
  - question: Can I use ChatGPT with my own API key?
    answer: The ChatGPT app itself does not accept an API key, and a ChatGPT subscription and OpenAI API billing are separate products. With an OpenAI API key you can use the same GPT models in a BYOK app such as Besidka and pay OpenAI per use. OpenAI sells API credit in advance, with a minimum purchase of $5 as of 30 November 2026. The ChatGPT app has features that an API key does not give you, such as its own apps and voice mode. The BYOK guide has the steps.
  - question: Can I start for free?
    answer: Yes, with a Gemini API key from Google AI Studio. Creating one needs a Google account but no card or billing account, and Besidka itself is free. [How to get a free Gemini API key](/guides/gemini-api-key) has the steps and a short video. The free tier has rate limits. Outside the EEA, Switzerland and the UK, Google may use your prompts and responses on the free tier to improve its products, so do not send anything sensitive; inside them, Google applies its paid-tier data terms to all use, including the free quota. Moving to the paid tier (a billing account; new accounts start on prepaid credit) stops Google using your prompts to improve its products. Other providers need prepaid credit or a card before their API accepts requests.
  - question: Which AI providers are supported?
    answer: "Besidka connects directly to seven AI providers: Anthropic (Claude Fable 5.2, Claude Opus 5.6, Claude Sonnet 5.6 and Claude Haiku 5.5), OpenAI (GPT-6.3 Astra, GPT-6.2 Sol, GPT-6.1 Terra and the wider GPT family), Google AI Studio (Gemini 4 Carbon, Gemini 4 Neon, Gemini Helium, Gemini 4 Hydrogen, Gemini 3.8 Flash and other Gemini models), xAI (Grok 4.7 and other Grok models), DeepSeek (DeepSeek V4 Pro and DeepSeek V4.1 Flash), Moonshot AI (Kimi K3.1 Pro, Kimi K3 and other Kimi models) and Qwen (Qwen4 Max, Qwen3.8 Flash and other Qwen models). Instead of per-provider keys, you can also route chats through your own AI gateway account (Vercel AI Gateway, Cloudflare AI Gateway or OpenRouter), using the models that gateway makes available to your account. For web search, you can add your own Brave Search or Exa key and use it with any model that supports tool calling, whichever provider or gateway runs it. Check the GitHub repository for the full, current model list."
  - question: How is pricing calculated?
    answer: Besidka itself is free to use and open-source. You pay your AI provider (such as Anthropic, OpenAI, Google, xAI, DeepSeek, Moonshot AI or Qwen) directly at its published API rates, including token usage and any image-generation charges. If you route chats through an AI gateway, you pay that gateway at its own rates instead. If you add a Brave Search or Exa key for web search, that search provider bills you separately at its own rates. There is no monthly fee, no seat charge, and no Besidka markup on any of these. You pay only when you use a provider-backed feature.
  - question: Can I choose how deep web search goes?
    answer: Yes, with your own Exa key. You pick a search level for each message in the web search menu of the chat input, and the price shows next to every level. Lite costs $4 per 1,000 searches and is the fastest, Auto costs $7 per 1,000 and is the default, and Deep costs $12 per 1,000, searches in several steps and is slower. Exa bills your own key, and the info menu of each answer shows what its search cost.
  - question: Does Besidka support deep research like ChatGPT?
    answer: "Yes, and you pick the model. Switch it on once in Labs, then turn on Deep research in the + menu, and almost any chat model runs the research on your own keys: Claude, GPT, Gemini, Grok, DeepSeek, Kimi, Qwen or a model from a gateway. With a direct key, most models search the web themselves, so you need no other key. You can also add a Brave Search or Exa key, and through a gateway you need one. The model may ask a few questions first, then it plans the work, reads up to 60 or 120 sources and writes a report with links to them. A second switch in Labs raises that to 200 sources. With an Exa key it also reads full pages; with a Brave key it works from longer search extracts. The reasoning level that you choose applies to the whole research: a higher one takes longer and costs more. It runs in the background, so you can close the tab, and a push notification tells you when the report is ready. In our test runs at the lowest reasoning level, a report from up to 60 sources took from half a minute to five minutes and cost from about $0.04 with a small Gemini model to about $0.76 with Claude Sonnet 5.6, search included. One with 193 sources took about three and a half minutes and $0.43 with Claude Haiku 5.5. With a Google key you can also run Google's own Gemini Deep Research agents, at roughly $1 to $7 per report."
  - question: Can I stop deep research or limit what it costs?
    answer: "Yes. Before a run starts you see an estimate and set a cost limit, and the search stops before it reaches that limit. When Claude, GPT, Gemini, Grok or Qwen searches the web itself, the limit is approximate, because one request can run several searches. The last request can end slightly above it, and the short request that prepares the questions before the start is billed on top. When the price of a model is unknown, Besidka says so and limits the searches, pages and time instead. When the model searches itself, only the time limit is exact. While it runs you see the sources, the searches and the money spent so far. Press Write report now to get a report from what it has found, or Cancel to end it without a report. You pay your providers for what the run used until then. The limit works inside Besidka and does not change the limits of your provider account."
  - question: Can I dictate messages instead of typing?
    answer: Yes. When the message box is empty, the Send button turns into a microphone. Press it and talk, and your words appear in the box phrase by phrase while you speak. Nothing is sent until you press Send, so you can fix a word first. On a computer you can also hold Space in the message box to talk. Voice input detects your language on its own and runs on your own key, OpenAI's GPT Transcribe at $0.0045 a minute or Google's Gemini Transcribe 1 at about $0.0032 a minute, and its cost is added to the message it went into.
  - question: Does Besidka keep my voice recordings?
    answer: No. When you dictate, each phrase goes to the provider or gateway of the voice model you use, to be turned into text. Besidka keeps the text and, with the message, a usage record of how many seconds you spoke and the estimated cost. The audio is never saved, neither on Besidka's servers nor in your browser, and silence between phrases is never sent. The same goes for a voice chat on dictation and read aloud. In a voice chat with a live voice model, your voice goes straight from your browser to the voice provider or gateway. You can turn voice input off in Labs.
  - question: Can I talk with a model and hear its answers?
    answer: "Yes, with your own OpenAI, Google or xAI key, or through Vercel AI Gateway. Switch on Voice chat once in Labs, then press the sound wave button in the message box and talk. The voice model you picked, OpenAI's GPT-Live 1.2, Google's Gemini Live 1 or xAI's Grok Voice 3.0, listens and speaks, and the model you picked for the chat, such as Claude, GPT, Gemini or DeepSeek, writes the answer. Each voice model has its own female and male voices, and you can listen to them before you choose. You can interrupt the answer at any time, and the conversation stays in the chat as text. The provider bills the voice to your key: $0.05 a minute for GPT-Live, usually $0.03 to $0.08 for Gemini Live, and $0.08 plus $0.004 for each text it reads for Grok Voice. The answers cost the same as in a typed chat, and the screen shows the time and the estimated cost while you talk. Your voice goes straight from your browser to the voice provider or gateway you picked, together with the last messages of the chat, and Besidka never stores the audio. Without a key for a live voice model you can still talk: your dictation model writes down what you say, and your device or an AI voice reads the answer. A DeepSeek or Qwen key is enough for that, an Anthropic or Moonshot AI key alone is not."
  - question: Can Besidka read replies aloud?
    answer: "Yes. Open the menu of a reply and choose Read aloud. A voice installed on your device reads for free, and the text stays on the device. For a more natural voice, use your own OpenAI, Google, xAI, DeepSeek or Qwen key, or a voice model you pick under your AI gateway. Most of these voices cost about 1 to 3 cents for a minute of speech, billed to your key, and the cost is added to the reply. The provider of the voice gets the text of the reply, and Besidka asks you before the first time. Code blocks and tables are left out, and the sound is never stored."
  - question: Can Besidka generate images and documents?
    answer: Yes to both. For images, select Create image with a supported OpenAI, Google or xAI chat model, and Besidka generates one image per request. For documents, ask a chat for a report, a spreadsheet or a slide deck, and the model builds a PDF, Word, Excel or PowerPoint file that you can preview in the chat and download. Both are stored privately in your file library. They count toward your storage quota and stay available to download. You can also attach Word, Excel and PowerPoint files, and the model reads the text in them.
  - question: What are artifacts?
    answer: Artifacts are interactive pages and small apps that a model builds in a chat, such as a quiz, a chart, a calculator or a diagram. One opens in a side panel next to the chat, with a Preview tab and a Code tab, and every change is kept as a version. An artifact can save your progress and, if you allow it, ask a model with your own key. It runs in a sandbox that is separate from Besidka.
  - question: Can a model run code?
    answer: Yes, with your own Anthropic, OpenAI or Google key. Run code uses your AI provider's own sandbox, so the model can calculate, read a file or make a chart or a file. It is opt-in in Labs and stays off until you switch it on, because your provider may bill the sandbox time to your key. It is not offered in a chat that holds Google data.
  - question: Does Besidka remember things about me?
    answer: Only what you let it. Besidka keeps small memory entries about you and about each project. Open Profile, Memory to read, edit, export or delete them, or write what to change in plain words and approve a preview before anything is saved. You can also ask in a chat, for example "remember that I prefer short answers". Generating memory from your chats in the background is off until you switch it on, and then it runs on your own API key. Card numbers, passwords, health details and other sensitive data are refused, not stored. [How memory works](/memory) covers each part.
  - question: Can Besidka use my past chats and project files?
    answer: Yes, and you decide how. With Search and reference chats on, which is the default, the model can search your earlier chats, and every time it does, the answer shows a Searched your chats step with links to the chats it used. A project can hold files, notes and its own memory, which only that project's chats use. To keep one chat out of all of this, switch on Don't use this chat for memory. The chat stays in your history, but memory no longer reads it, the model cannot search it, and entries generated only from that chat are removed.
  - question: Can Besidka use my Google Drive, Gmail and Calendar?
    answer: Only if you switch it on in Labs. With Besidka's own Google client you pick files in Google's file picker, and Besidka reads only those files, never the rest of your Drive. If you ask for it, the model can also change a Google Doc or Sheet you picked, as long as you own it and it is not shared, and it asks you before each change, unless you set that tool to Always allow in your own Google client. In a shared Google Doc it can only add suggestions, and it always asks first. For Gmail, Calendar and a search of your whole Drive, you connect your own Google client, a free Google Cloud project that takes about ten minutes to set up ([video guide](/guides/google-oauth-client)). Besidka can then search and read your mail, create drafts, list your events and add an event without guests. It never sends an email and never invites anyone. Google content goes only to AI providers whose terms say they do not train on API data, and you can disconnect at any time. [The Privacy Policy](/privacy-policy#google-drive-gmail-and-calendar) lists everything.
  - question: What are connectors?
    answer: A connector links your chats to a remote MCP server, so the model can use that server's tools. You can add your own server or pick one from the directory, and servers that need a sign-in use OAuth. A tool that changes or deletes something asks first. Besidka shows an approval card with what the tool will do before the call runs. Plain read-only tools may run without asking. You can set any tool to always allow or to block.
  - question: What are skills and slash commands?
    answer: A skill is a set of instructions, with optional reference files, that a model loads when it needs them. It follows the open Agent Skills format and works on any model. Write one in Besidka, start from a template, or import an archive, pasted text or a GitHub link. An imported skill stays off until you review it. Type / in the chat input to run a skill as a command. If a skill ships scripts, a Claude model can run them in Anthropic's code sandbox on your own Anthropic key, once you switch on Code execution and Skill scripts in Labs.
  - question: What are smart checks with TypeSafe AI?
    answer: Optional extra checks that run on a second key, from TypeSafe AI. Its Jev model is a decision model, not a chat model. It answers short yes/no questions, such as whether a message needs a web search, whether a memory entry holds sensitive data, or whether a project file hides instructions aimed at the AI. There are seven checks, each with its own switch, and a slow or failed check never blocks you. A check costs a fraction of a cent on your own TypeSafe AI account, and Besidka works fully without the key. [How to get a TypeSafe AI API key](/guides/typesafe-ai-api-key) explains each check, what it sends and how well it works.
  - question: Can I see what a chat made and used?
    answer: Yes. In an open chat, the Chat button in the navigation pill opens a side panel with what the chat made (files, documents and artifacts), what you gave it, and which memory, web sources, connectors and skills it used. The same panel shows the chat's total cost and has the Branch and Share buttons.
  - question: Can I share a chat?
    answer: Yes. Any chat can be shared via a public, unguessable link. Recipients view a read-only copy without needing an account, and can branch it into their own chats. You control per-share options like link expiry, search-engine indexing, and whether images, file names, message details, or your avatar are visible, and you can revoke a share at any time. Shared files are served through short-lived, revocable tokens rather than a public bucket.
  - question: What is Labs?
    answer: Labs is a tab in your profile where you switch on features that run on your own keys or are still being tested, such as Run code, Google Drive, Gmail and Calendar. They stay off until you turn them on, and you can turn them off again at any time. Labs features may change or be removed. Labs is not a paid plan, and Besidka stays free.
  - question: Do you store my API keys?
    answer: Your keys are stored encrypted in Cloudflare D1, isolated per account behind Better Auth session guards. They are never logged, and a key is sent to no one but the company that issued it, when Besidka calls it for you. You can delete them from your profile at any time.
  - question: Is my chat history private, and what do I consent to?
    answer: On the hosted version at besidka.com, your chats, memory and files are stored on Cloudflare and scoped to your account, so only you can read them through the app. If you self-host, they are stored in your own Cloudflare account and no third party has access. Messages go to the AI provider or gateway whose key you use, web searches to the search provider you pick, and, only if you add a TypeSafe AI key, the text its checks need goes to TypeSafe AI. Each of them applies its own data terms. Before your first message, Besidka asks for a separate consent to store any sensitive information you choose to include, to send it to the providers whose keys you add, and to check text automatically before it is saved to memory so that sensitive topics stay out. You can withdraw it in Profile, Security, Privacy & consent. The [Privacy Policy](/privacy-policy) lists every recipient.
  - question: Can I self-host this?
    answer: Yes. Besidka is MIT-licensed and designed to run on Cloudflare Workers. Clone the repository, configure your Cloudflare account per the README, and deploy with pnpm run deploy. You bring the Cloudflare account.
  - question: How to pronounce Besidka?
    answer: |-
      Besidka is pronounced “beh-SEED-kah”.

      - “Be-” (Rhymes with “beh” as in “meh”). A short, soft sound. Do not pronounce it like the English word “be” (bee). It should be a short 'e' sound.
      - “-SID-” (Rhymes with “deed”). This is the stressed syllable. You should say this part a little louder and longer than the others.
      - “-ka” (Rhymes with “ah”). A crisp 'k' followed by a short 'a' (like the 'a' in “father”).
features:
  - icon: lucide:layers
    title: Multiple AI models
    body: Switch between the latest models from Anthropic, OpenAI, Google, xAI, DeepSeek, Moonshot AI and Qwen in one place, on your own keys or through your own AI gateway.
  - icon: lucide:brain
    title: Reasoning mode
    body: Enable step-by-step thinking for complex questions. The model works through its reasoning before giving a final answer.
  - icon: lucide:globe
    title: Web search
    body: "Ground AI answers with real-time web context and inline sources. Pick your search provider: the model's built-in search, or your own Brave or Exa key. With Exa, choose the Lite, Auto or Deep level for each message."
  - icon: lucide:telescope
    title: Deep research
    body: Pick almost any model and let it search, read up to 200 sources and write a report with links while you do something else. You see an estimate and set a cost limit first, get a push notification when it is done, and can save the report as Word, PDF or an artifact. Opt-in in Labs, with a separate switch for 200 sources.
  - icon: lucide:mic
    title: Voice input
    body: Press the mic and talk. Your words appear in the message box phrase by phrase, ready to edit before you send. Runs on your own key, for less than half a cent a minute with OpenAI or Google, and the audio is never stored.
  - icon: lucide:audio-lines
    title: Voice chats
    body: Talk with the model you picked and hear its answer. Interrupt it at any time, and choose a female or male voice. Runs on your own OpenAI, Google or xAI key, from about 3 cents a minute, or on your dictation model and a read aloud voice. Opt-in in Labs.
  - icon: lucide:volume-2
    title: Read aloud
    body: Listen to any reply. A voice of your device reads for free, or pick a natural AI voice on your own key for about 1 to 3 cents a minute.
  - icon: lucide:image-plus
    title: AI image generation
    body: Generate one image at a time with supported OpenAI, Google and xAI models. Besidka saves each result privately in your file library so you can preview and download it.
  - icon: lucide:file-text
    title: PDF, Word, Excel and PowerPoint
    body: Ask for a report, a spreadsheet or a slide deck and get a file you can preview in the chat and download. Attach Word, Excel and PowerPoint files too, and the model reads their text.
  - icon: lucide:app-window
    title: Artifacts
    body: Ask for a quiz, a chart, a diagram or a small app and it opens next to the chat, with a Preview tab, the code and every version. Save your progress in it, or let it ask a model with your own key. It runs in a sandbox that is separate from Besidka.
  - icon: lucide:square-terminal
    title: Run code
    body: Let a model run code in your provider's own sandbox to calculate, read a file or make a chart. Works with your own Anthropic, OpenAI or Google key, so your provider may bill the sandbox time. Opt-in in Labs.
  - icon: lucide:folder-kanban
    title: Projects
    body: Group related chats under a project with shared instructions, files, notes and memory so every conversation has context.
  - icon: lucide:paperclip
    title: File attachments
    body: Send images, PDFs and Word, Excel and PowerPoint files. Files are stored in Besidka's Cloudflare R2 storage under your account's quota, or in your own bucket if you self-host, and can be reused across different chats.
  - icon: google-brand:drive
    title: Google Drive
    body: Pick files from Google Drive in the + menu. Besidka reads only the files you pick, never the rest of your Drive, and keeps a copy in your file library. The model can suggest edits in a Doc, also a shared one, or change cells in a Sheet that you own and have not shared. Opt-in in Labs.
  - icon: google-brand:gmail
    title: Gmail
    body: With your own Google client, the model can search and read your mail and write drafts that Besidka never sends. Opt-in in Labs.
  - icon: google-brand:calendar
    title: Google Calendar
    body: With your own Google client, the model can check your calendar and add an event without guests. Opt-in in Labs.
  - icon: lucide:plug
    title: Connectors
    body: Connect your own remote MCP servers, or pick one from the directory, and let the model use their tools in a chat. Servers that need a sign-in use OAuth.
  - icon: lucide:shield-check
    title: Approval before changes
    body: Connector tools that change or delete something ask for your approval first, and the approval card shows what the tool will do. Plain read-only tools may run without asking. You can set any tool to always allow or block.
  - icon: lucide:wand-sparkles
    title: Skills and slash commands
    body: Save reusable instructions as Agent Skills, start from a template or import one, and any model loads them when it needs them. Type / in the chat input to run a skill as a command.
  - icon: lucide:panel-right
    title: Chat context panel
    body: "One side panel shows what a chat made and used: its files and artifacts, what you gave it, and the memory, web sources, connectors and skills it used. Branch, share and see the chat's cost there too."
  - icon: lucide:git-branch
    title: Chat branching
    body: Fork any conversation mid-thread to explore a different direction without losing the original.
  - icon: lucide:share-2
    title: Shareable chats
    body: Share a chat with a public, unguessable link. Anyone can view it without an account and branch it into their own chats. You control expiry, indexing, and what's visible.
hero:
  eyebrow: OPEN SOURCE · SELF-HOSTABLE · NO SUBSCRIPTION
  headline: "Besidka: BYOK AI chat. Pay only for the AI you use"
  subheadline: Use GPT, Gemini, Claude, DeepSeek and more in one chat with your own API keys. No subscription, no markup, and you see the price of every message.
  primaryCta:
    label: Start chatting
    href: /signup
    icon: lucide:arrow-right
  secondaryCta:
    label: View on GitHub
    href: https://github.com/besidka/besidka
    icon: streamline-logos:github-logo-2-solid
  guideLink:
    label: The fastest way to start chatting with AI
    href: /guides/gemini-api-key
steps:
  - icon: lucide:user-plus
    title: 1. Sign up
    body: Create a free account with email and password, or sign in with Google or GitHub. No credit card required.
  - icon: lucide:key
    title: 2. Add your API key
    body: Paste an API key from Anthropic, OpenAI, Google AI Studio, xAI, DeepSeek, Moonshot AI or Qwen into your profile, or connect your own AI gateway instead. The easiest start is a free Gemini key from Google AI Studio, which needs no card. Keys are encrypted at rest and never shared with anyone but the company that issued them.
  - icon: lucide:message-square
    title: 3. Start chatting
    body: Open a new chat, pick your model, and go. You pay your provider or gateway directly. Besidka adds nothing on top.
video:
  src: /videos/demo.mp4?v=10
  poster: /promo/poster.webp?v=5
  caption: A 99-second tour of Besidka
  qualities:
    - src: /videos/demo-1080.mp4?v=10
      size: 1080
      label: 1080p
    - src: /videos/demo.mp4?v=10
      size: 720
      label: 720p
    - src: /videos/demo-360.mp4?v=10
      size: 360
      label: 360p
  captions:
    - src: /videos/demo.en.vtt?v=10
      label: English
      srclang: en
      default: true
  markers:
    - time: "0:00"
      label: Any model
    - time: "0:07"
      label: Desktop and phone
    - time: "0:11"
      label: Reasoning
    - time: "0:15"
      label: Search and cost
    - time: "0:22"
      label: Deep research
    - time: "0:32"
      label: Voice input
    - time: "0:41"
      label: Voice chats
    - time: "0:51"
      label: Images
    - time: "0:54"
      label: Documents
    - time: "0:59"
      label: Artifacts
    - time: "1:03"
      label: Code and diagrams
    - time: "1:11"
      label: Projects and files
    - time: "1:17"
      label: Google
    - time: "1:24"
      label: Connectors and approvals
    - time: "1:30"
      label: Skills and commands
    - time: "1:36"
      label: Get started
  thumbnails: true
---

::home-bubble{role="user" sr-label="User requesting a product demo"}
Show me what it looks like.
::

::home-bubble{wide role="assistant" sr-label="Product screenshot carousel"}
Here is a quick look at what Besidka can do.

:home-carousel
::

::home-bubble{role="user" heading id="community"}
How many people are using this?
::

::home-bubble{wide role="assistant" sr-label="Community size"}
We are an early, growing community. Here is where things stand today.

:home-stats
::

::home-bubble{role="user" heading id="subscriptions"}
I pay for ChatGPT Plus and rarely use it. Is there an alternative without a subscription?
::

::home-bubble
---
role: assistant
sr-label: Explanation of the BYOK cost advantage
---
Yes, if you are fine creating an API key.

A flat fee costs the same whether you send ten messages or ten thousand. That is a fair deal if you use the app heavily and a poor one if you do not.

With your own API key you pay the provider for each message instead, at its published rates, and Besidka shows the price of every one. There is no subscription and no Besidka markup. The quickest way to try it is a free Gemini key, which needs no card: see [how to get a free Gemini API key](/guides/gemini-api-key).

Free tiers are fine for plain text chat. They limit other things: ChatGPT Free allows [3 file uploads a day](https://help.openai.com/en/articles/8555545-file-uploads-faq) and [limited image generation](https://help.openai.com/en/articles/9275245-chatgpt-free-tier-faq), and the free Gemini app gives access to fewer models than the paid plans ([Gemini models by plan](https://support.google.com/gemini/answer/18648722)). Whether paying per use is cheaper for you depends on how much you use AI, so check the comparison below.
::

::home-bubble
---
role: assistant
sr-label: BYOK solution summary and call to action
---
Your keys, your costs, your data.

Connect your own key from any of seven AI providers, or route through your own AI gateway, and pay only for what you use. There is no monthly fee, no per-seat charge and no Besidka markup. Switch between the latest Claude, GPT, Gemini, Grok, DeepSeek, Kimi and Qwen models in one place. Add or remove keys any time from your profile. Because Besidka is open-source and self-hostable, you are never locked in.

New to BYOK? The [BYOK guide](/byok) walks through getting a key, adding it, how cost works and where keys are stored.

  :::home-cta
  ---
  primary:
    label: Start chatting
    href: /signup
    icon: lucide:arrow-right
  secondary:
    label: How it works
    href: "#how-it-works"
  align: left
  ---
  :::
::

::home-bubble
---
role: user
heading: true
id: benefits
---
Why should I pick this over a regular subscription?
::

::home-bubble
---
wide: true
role: assistant
sr-label: Key customer benefits of using Besidka
---
:home-features{columns="3" set="benefits"}
::

::home-bubble
---
role: user
heading: true
id: how-it-works
---
How do I get started?
::

::home-bubble
---
wide: true
role: assistant
---
:home-features{set="steps"}
::

::home-bubble{role="user" sr-label="User asking for a live demo of the app"}
Can I see it in action?
::

::home-bubble
---
wide: true
role: assistant
sr-label: Demo video showing Besidka in action
---
Here is a short walkthrough of the key features.

:home-video
::

::home-bubble
---
role: user
heading: true
id: features
---
What can I actually do with it?
::

::home-bubble
---
wide: true
role: assistant
---
:home-features{set="features"}
::

::home-bubble{role="user" heading id="use-cases"}
Who is it for?
::

::home-bubble
---
role: assistant
sr-label: Who Besidka is and is not a good fit for
---
A good fit if you:

- use AI every day for search, translation, PDFs, images or code
- do not want another subscription
- are fine creating an API key in a provider's developer console
- want several models in one place and want to see what each message costs

Probably not for you if you:

- already pay for ChatGPT Plus or Pro, Claude Pro or Google AI Pro and rarely hit their limits. Those apps do more than a chat window, such as agents and desktop apps
- do not want to deal with API keys, or with adding a card or prepaying credit at a provider

For scale: the maintainer's own non-work use costs between $1 and $5 a month. That is one person's usage, not a promise, and your bill depends on the models and how much you chat.
::

::home-bubble
---
role: user
heading: true
id: pricing
---
What does it cost compared to ChatGPT, Gemini and Claude subscriptions?
::

::home-bubble
---
wide: true
role: assistant
sr-label: Pricing comparison between Besidka and subscription alternatives
---
:home-comparison
::

::home-bubble{role="user" heading id="self-hosting"}
Can I self-host Besidka?
::

::home-bubble
---
role: assistant
sr-label: Self-hosting and community information
---
Besidka is built on Cloudflare Workers and ships with everything you need to run your own instance. Configure your Cloudflare account per the README, then deploy with pnpm run deploy. The license is MIT: use it, fork it, contribute back.

:home-stars
::

::home-bubble
---
role: user
heading: true
id: about-the-name
---
What does “Besidka” mean?
::

::home-bubble
---
wide: true
role: assistant
sr-label: Explanation of the name "Besidka"
---
Besidka, Ukrainian “бесідка”, is an open-source AI chat application. The name is the Ukrainian word for a garden gazebo, a place to sit, talk, and think. Similar words exist across other Slavic languages, such as “besídka” in Czech and “besiedka” in Slovak, and all of them derive from the Proto-Slavic root besěda (meaning “speech,” “conversation,” or “council”).
::

::home-bubble
---
role: user
heading: true
id: faq
---
I have more questions.
::

::home-bubble
---
wide: true
role: assistant
---
:home-faq
::

::home-bubble{wide role="assistant" sr-label="Final call to action"}
Add your own API key, see what each message costs, and stop paying for months you did not use. Besidka is open source, MIT licensed and self-hostable.

  :::home-cta
  ---
  primary:
    label: Start chatting
    href: /signup
    icon: lucide:arrow-right
  secondary:
    label: View on GitHub
    href: https://github.com/besidka/besidka
    icon: streamline-logos:github-logo-2-solid
  align: center
  ---
  :::
::
