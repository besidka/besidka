---
title: "Terms of Use"
description: "The rules for using the hosted Besidka service — what you can expect from me, what I expect from you, how to report content, and where you stand legally."
updatedAt: 2026-11-20
summary: "Besidka is a free AI chat app run by one person in Poland. You bring your own AI provider API key, or your own AI gateway account, and optionally your own Brave or Exa search key and your own TypeSafe AI key for optional checks, and you pay each of those companies directly — you never pay me. You must be at least 18. You are talking to an AI system, so its answers can be wrong or invented and are never professional advice. You keep your content; I only use it to run the service for you. People can also share a space in an organization. The organization then brings the keys and pays its providers, decides who is a member and what is allowed, and is responsible for the data of its people, which I process for it under the data processing terms below. What you put into a shared project belongs to the organization and stays when you leave. You may connect an AI app of your choice to your account, and what it does with your data is between you and that app. You may also add a connector, a remote server whose tools your chats can use. You answer for the account you give it, what it does in a service after you approve a call is your action, and I do not check or control any server. You may connect Google Drive, Gmail and Google Calendar; Google's terms apply to that use, a Google client of your own is your responsibility, Besidka never sends an email, invites anyone or deletes or shares anything in Google, and what an approved call creates there is your action. Share links make a chat readable by anyone who has the link, every extra on a new share starts off, and you should only publish content you have the right to publish. Artifact links make an AI-generated artifact openable by anyone who has the link; such pages are never indexed and say they are AI-generated and not reviewed by me, and an artifact must not phish, ask visitors for passwords, payment details, who they are or how to contact them, redirect them, try to spend their keys, target children or serve as website hosting. Anyone can report illegal content to me by email, or with the report form on an artifact, and a person will look at it; rights holders can send a copyright notice to the same address, and the same address takes removal orders for terrorist content. I limit my liability only as far as the law allows, and never for intentional harm, gross negligence, or death or personal injury."
---

## Who I am

The hosted Besidka service at **besidka.com** is provided by **Serhii Chernenko**, an individual resident in Poland (European Union). Besidka is a personal, non-commercial project and **not a registered business** — there is no company, no sole proprietorship and no VAT registration behind it.

- Name: **Serhii Chernenko**
- Email: **:privacy-email-link{}**
- Location: **Poland (European Union)**

That one address handles everything except help with the app itself, which has its own address (see [Contact](#contact)) — general questions, privacy requests, reports of illegal content, and inquiries from authorities. It is read by a person, not a bot, and it is the fastest way to reach me.

In these terms, "I" and "me" mean the person above, and "you" means the person using the service. If you act for an [organization](#organizations), "you" also means that organization.

## What these terms cover

These terms are an agreement between you and me about the **hosted service at besidka.com**.

They do not cover copies of Besidka that other people run. If you run your own copy, you set your own terms, you are the data controller for it, and under the EU AI Act you are the provider or deployer of that system. I have no access to and no responsibility for it.

By creating an account or using the service you accept these terms, and the app asks you to confirm that in a box before you send a message. If you do not accept them, please do not use the service.

Whoever creates an [organization](#organizations) also accepts these terms for it, including the [data processing terms](#data-processing-for-an-organization).

## The service

Besidka is a chat interface to third-party AI models. I provide the interface, the storage for your chats and files, and the plumbing that talks to the model.

**I do not provide the AI model.** You supply your own API key from an AI provider (currently Anthropic, OpenAI, Google AI Studio, xAI, DeepSeek, Moonshot AI or Qwen), and your prompts are sent to that provider using your key.

Instead, you may route a chat through your own account with an AI gateway (currently Vercel AI Gateway, Cloudflare AI Gateway or OpenRouter). Your prompts are then sent to that gateway using your gateway credentials, and the gateway passes them on to the model you selected.

**I do not provide web search either.** You may add your own API key from a search provider (currently Brave Search or Exa) and turn it on for a message. The search query your model writes, from your prompt or from other text it has in the chat, is then sent to that search provider using your key.

**The optional checks are not an AI model either.** You may add your own API key from **TypeSafe AI**, and Besidka then asks TypeSafe AI's Jev model short yes/no questions for the checks you leave on, such as whether a message needs a web search or whether a memory entry holds sensitive information. Jev adds no chat model and never answers your messages. A slow or failed check never blocks you, and Besidka works fully without the key. What each check sends is listed in the [Privacy Policy](/privacy-policy#typesafe-ai-checks).

In an [organization](#organizations), the keys are usually those of the organization, and your prompts are sent with them.

Each AI provider, AI gateway, search provider and TypeSafe AI is a separate company, with its own terms and its own bill.

## There is no payment

The hosted service is **free**. There is no subscription, no paid tier, no advertising, no donations and no payment processor. You never pay me anything and I never ask for card details.

You pay your **AI provider** directly for the model usage under your own account with them. If you route a chat through an **AI gateway**, you pay that gateway directly under your own account with it. If you use a **search provider**, you pay that search provider directly under your own account with it, and that is a separate bill from your model usage. If you add a TypeSafe AI key, each check is billed by TypeSafe AI to your own account, again separately. Their pricing, invoices and limits are between you and them. I do not resell, mark up or take a share of any of it, and I am not a party to those contracts. An [organization](#organizations) pays its providers in the same way, for everybody who uses its keys, and pays me nothing.

Because you never pay me for anything, there is nothing to refund and no right of withdrawal from a purchase arises.

### If that ever changes

The absence of any revenue is not an accident, and it is part of what these terms are built on. If I ever introduce advertising, sponsorship, donations (including a "buy me a coffee" style button to cover hosting), a paid tier, or any monetization of user data, the service stops being a non-gainful personal project. I would then publish a full set of service-provider details, including a postal address, and update these terms before that change takes effect, with advance notice as described under [Changes to these terms](#changes-to-these-terms).


## Who may use it

You must be at least **18 years old**. Besidka only works with an AI provider API key, your own or the one of an [organization](#organizations) you are in, and the providers set their own minimum age for an API account — Google AI Studio requires you to be 18 or over. You cannot use Besidka without a key from such an account, so 18 is the minimum here too, also for the people of an organization.

I ask you to confirm you are 18 or over when you sign up: in the box you tick when you sign up with email, and by continuing when you sign up or sign in with Google, GitHub or the account of your company. I ask again in the app before your first message. I do not ask for your date of birth. If you are under 18, do not create an account. If you find out that someone under 18 has one, tell me at **:privacy-email-link{}** and I will delete it.

## Your account

- Give a real email address you control. You need it to verify your account and to reset your password.
- Keep your password and your session to yourself. You are responsible for activity under your account.
- One person per account. Do not share an account.
- Tell me at **:privacy-email-link{}** if you think someone else has access to your account.

You can delete your account at any time from your settings. That deletes your account and its data — see the [Privacy Policy](/privacy-policy) for exactly what happens, including the 30-day backup window. If you are the only owner of an [organization](#organizations) that has other members, first make somebody else an owner or delete the organization. What belongs to an organization stays there.

## You need your own API key

This section applies to every key you enter: an AI provider key, an AI gateway key or credential, a search provider key, and a TypeSafe AI key. It applies in the same way to the sign-in details you give a connector (a token, or a key or header you paste), which the [Connectors](#connectors) section covers, and to the client id and secret of your own Google client, which the [Google Drive, Gmail and Calendar](#google-drive-gmail-and-calendar) section covers.

It also applies to the keys an [organization](#organizations) adds. There, "you" and "your account" mean the organization: it needs the right to the key and it pays for what its members use. If the organization has no key for a provider and lets members use their own, a request on your own key is billed to you.

- You must have the right to use the API key you enter, and you must comply with the terms and usage policies of whoever issued it — your AI provider, AI gateway, search provider or TypeSafe AI. Breaking them is between you and them, but it can also mean Besidka stops working for you.
- Your key is stored encrypted (see the [Privacy Policy](/privacy-policy)), but you should still treat entering a key anywhere as a decision with risk. Use a key scoped and limited to what you need, and rotate it if you have any doubt.
- You are responsible for the usage costs your key incurs, including costs from long conversations, large attachments, deep research runs and the AI requests of artifacts that you allow.
- **A search provider key is a separate cost.** Every search your model runs with your Brave or Exa key is billed to your Brave or Exa account, separately from what your AI provider or AI gateway charges for the model usage. One message can run more than one search.
- **Deep research spends on your keys in the background.** Deep research on a chat model uses your AI key, and your Brave or Exa key if it searches with one, and goes on after you close the page. When you send the request, the model writes its questions first. That is one or two small requests, or two to four inside a chat, and your provider bills them outside of the estimate and the limit. Before the research starts you see an estimate and the cost limit of the run. The estimate is not a price. If a price is unknown, the card says so, and the run has no cost limit, only limits of searches, pages and time. With a cost limit, the run stops searching before it and writes the report with what is left, but a last request can end slightly above it, and a cost that your provider or gateway does not report cannot be counted. When the provider of the model searches the web itself, it bills those searches to your account there. With Anthropic, OpenAI, Google, xAI and Qwen the cost limit is then approximate, because one request can run several searches. The number of searches is then only what Besidka asks for, and the model can run more, so time is the limit that always holds. This limit works inside Besidka only, not in your provider's account. You can end a run at any time. If you stop it, the model still writes the report from what it has found, and your provider bills that too. If you cancel it, you get no report and pay for what it used until then, including a request that was already under way.
- **TypeSafe AI is a separate cost too.** Every check you leave on is billed to your TypeSafe AI account, a fraction of a cent each, separately from your model usage. You can switch single checks off, or delete the key to stop all of them.
- **An AI gateway bills you itself.** If you route a chat through a gateway, the model usage is charged through your gateway account, under the gateway's own pricing and terms.
- I cannot see, refund or cap your spending with any of them. Set spending limits in your provider, gateway and search provider accounts if you want a ceiling.
- **Running code is the provider's service, on your key.** If you turn on **Run code**, the code runs in the sandbox of your own Anthropic, OpenAI or Google account, under that provider's terms and usage policy, which apply to you directly. I do not run the code and I cannot see or cap what it costs. Anthropic's document skills, if I offer them, are Anthropic's: they run under your own agreement with Anthropic, and I do not license or distribute them. The same applies to the scripts of one of your own skills that you allow to run there (see [Skills](#skills)).
- **Voice input is your provider's service, on your key.** If you use voice input, your recording is turned into text by the speech-to-text service of your own OpenAI, Google, xAI, DeepSeek or Qwen account, or of the gateway you picked, under the terms and usage policy of that provider or gateway, and it is billed to your account there. I show an estimate of what it cost, but I cannot see or cap your spend.
- **Voice chats are your provider's service, on your key.** In a voice chat, a live voice model of your own OpenAI, Google or xAI account, or one you picked under your own Vercel AI Gateway account, listens and speaks, under the terms and usage policy of that provider or gateway. It is billed to your account there, also while you are silent or muted. A voice chat without a live voice model uses your voice input model and your read aloud voice instead, and the two points about them apply to it: each phrase you say and each part of an answer that is read is billed. I end a voice chat after a few minutes of silence and after 30 minutes, and I show an estimate of the cost, but I cannot see or cap your spend. End a voice chat when you are done.
- **Read aloud is your provider's service, on your key.** If a voice of a provider reads a reply to you, the text to speech service of your own OpenAI, Google, xAI, DeepSeek or Qwen account, or of the gateway you picked, makes the sound, under the terms and usage policy of that provider or gateway, and it is billed to your account there. That includes a part that was requested ahead and that you did not hear. I show an estimate of what it cost, but I cannot see or cap your spend. A voice of your own device costs nothing.

## You are interacting with an AI system

You are using an **AI system**. The text, code, summaries, images and reports you see are generated by a machine-learning model, not written by a person and not checked by me.

- **Output can be wrong.** Models state incorrect things confidently, and they invent facts, quotations, numbers, names, links and citations that look plausible. Verify anything that matters before you rely on it.
- **It is not professional advice.** Nothing you get from Besidka is medical, legal, financial, tax, psychological or other professional advice. It is not a substitute for a qualified professional. In an emergency, contact your local emergency services, not a chat app.
- **Deep research reports can be wrong in a specific way.** A deep research report may contain **fabricated or misattributed citations** — sources that do not exist, or real sources that do not say what the report claims. Open and read the sources yourself before citing them.
- Output is not unique to you. Another user with a similar prompt may receive substantially the same answer.
- Do not use output to make decisions about other people (hiring, credit, eligibility, discipline) without a human being who is competent to make that decision reviewing it.
- **Artifacts are AI-generated too.** An artifact is marked as AI-generated in the app, and every public artifact page carries a banner saying it was made by AI for a Besidka user and not reviewed by me, plus a machine-readable `ai-generated` tag. When you download an artifact as an HTML page, the file carries the same tag and a comment that names only the model, where it is recorded; Markdown and SVG downloads carry a one-line comment. Downloads of React components and diagrams as source code carry no mark. Like the image tag, these marks hold no prompt, account or other personal details and disappear when someone edits the file.
- **Documents and code results are AI output that I do not check.** That covers the PDF, Word, PowerPoint and Excel files the assistant makes, and the code and files that Run code produces. Check them before you use them. A spreadsheet can show empty cells where a formula should be until your program recalculates it.
- **Transcripts can be wrong.** Text from voice input is written by a machine-learning model. It can mishear names, numbers and words in another language, and it can miss or invent words. Read it before you send it.
- **Voice chats can mishear and misspeak.** The voice is made by AI, not by a person. It can mishear your question, and it can leave out or change parts of an answer when it reads it aloud. The text in the chat is the answer; check it there before you rely on it.
- **Read aloud can misread.** The voice is made by AI or by your device, not by a person. It leaves out code blocks, tables and files, and it can mispronounce, skip or change words. The text of the reply is what counts. If you record the voice and publish it, say that it is made by AI where the law requires.
- **Documents carry a mark.** A file the assistant makes has a machine-readable mark in its properties. It says the file was made by AI and names the model. It holds no prompt, account or other personal details. Standard document and metadata tools can read it. It can be missing from files that your provider's code or skills made. It is lost when someone re-saves, prints or copies the file. A document made by a connected app is marked as created by a connected app. It is marked as AI-generated only if the app says so.
- Images the model generates are labeled as AI-generated in the app and on share pages. An image that Run code makes from your own image is labeled as edited with AI. Where the provider adds Content Credentials (C2PA) to an image, Besidka keeps them. Otherwise Besidka tries to add a standard IPTC metadata tag that says the image was made by AI and names the model. The mark can be missing from some files, images saved before this was added were not changed, and re-saving an image or taking a screenshot removes it. The tag holds no prompt, account or other personal details. If you publish AI-generated content that could pass for real, label it where the law requires.

## Memory and project knowledge

Memory is optional and under your control. You can turn it off, turn off memory generation from chats, edit or delete any entry, reset it, or export it at any time.

- **Memory can be wrong.** An entry generated from your chats is an AI model's summary and can misunderstand, mix up or outdate what you said. Check it, correct it, or delete it.
- Memory does not keep sensitive topics or the items listed as never stored in the [Privacy Policy](/privacy-policy#memory), even if you ask.
- Generating memory from chats, building it from past chats, refreshing project memory and importing all run on your own API key and are billed to it. The app shows an estimate before building from past chats.
- Do not add files or notes to project knowledge that you have no right to use.

## Connected apps

You may connect an AI app made by someone else to your Besidka account, from its own settings, by approving it on a Besidka screen. The app then reads, and if you allowed it, changes or deletes, the chats, projects, files, memory and settings you approved. How this works and what it means for your data is in the [Privacy Policy](/privacy-policy#connected-ai-apps).

- **The app is yours to choose and yours to answer for.** I do not make, check or endorse any app. You decide whether to connect it and which permissions to give. What the app and its maker do with the data it receives, and what it does in your account with the permissions you gave, is between you and them, under their terms. Connect only apps you trust, and give write permission only where you need it. Deleting is a separate permission that is off until you tick it. Anything an app deletes through your account is deleted for good, exactly as if you had deleted it in Besidka, and I cannot restore it for you.
- **Your responsibilities do not change.** What an app reads or writes through your account is your content and your use of Besidka, so [Other people's data](#other-peoples-data) and [What you may not do](#what-you-may-not-do) apply to it as if you had done it yourself.
- **You can disconnect at any time** in **Profile → Connected apps**. The app stops working at once, on its next request. You can also remove single permissions there, and that takes effect on the app's next request too. Removing a permission only takes something away: to give an app more, reconnect it from the app and approve again. I cannot take back what the app already received.
- **I may disable an app or refuse to register it**, and revoke what it holds, if it abuses the interface, tries to go beyond what you approved, impersonates another app, or puts the service or other users at risk. I do not have to tell the app's maker first.
- **No guarantee.** Connected apps are provided as is, as everything else on the free service (see [Availability and changes to the service](#availability-and-changes-to-the-service)). I may change or remove the connection interface, its permissions and its limits, and an app can stop working because of it, because of a change by its maker, or because of a limit I set to protect the service.

## What you may not do

Do not use Besidka to:

- Break the law, or to produce, store or distribute illegal content, including child sexual abuse material, terrorist content, or content that infringes somebody else's copyright or trade marks.
- Harass, threaten, defame, stalk or doxx anyone.
- Produce malware, exploits, phishing pages or other material designed to break into systems or defraud people.
- Use code that you or the assistant write or run through Besidka, including with **Run code**, to attack or disrupt systems. That means no malware, no denial-of-service attacks or botnets, and no bypassing security controls without authorization. It also means no attacks on critical infrastructure, such as energy, water, transport, health or communications networks. The usage policy of your AI provider applies to code run on your key as well.
- Create, import or run a skill built to harm people or systems, or to get around the safeguards of Besidka or of a provider's service.
- Present AI output as human-written where doing so deceives someone to their detriment, or impersonate a real person or organization.
- Attack the service — no scraping at scale, no brute forcing, no attempt to bypass rate limits or access other users' data, no probing for vulnerabilities beyond good-faith reporting to me.
- Resell or wrap the hosted service as your own commercial product. You may self-host the code instead; that is what the license is for.
- Make or publish an [artifact](#artifact-links) that imitates a sign-in or payment form, asks visitors for passwords or payment details, asks them to identify themselves or for their contact details, account details or age, redirects visitors or tries to navigate its frame to another address (a link the visitor confirms in Besidka is fine), tries to spend visitors' API keys or to get more out of them than the request they confirm, is aimed at children under 13, or uses artifact links as general website hosting, a landing page or advertising.

## Connectors

A connector is a remote server that you add so that the AI model in your chats can use its tools, for example GitHub, Notion, Linear, Atlassian or another server whose address you give me. How it works and what it means for your data is in the [Privacy Policy](/privacy-policy#connectors-you-add). A connector is different from a connected app: an app reaches Besidka, and a connector is a service Besidka reaches for you.

- **You choose the server, and you answer for the account you give it.** You need the right to use the account, token or key you give a connector, and a work or school account may need your employer's or school's permission. Use a key limited to what you need. The rules in [You need your own API key](#you-need-your-own-api-key) apply to it.
- **What a connector does in a service is your action.** When a call you approved, or allowed to run without asking, creates, changes, shares or deletes something in a service, you did it, under that service's terms. Check the arguments in an approval before you allow it. A tool you allowed for good, or for a chat, runs without asking again until the tool changes, even after text from outside was read, in the same message or a later one, and that includes a tool that deletes or shares, so allow only what you are comfortable with. What a server does is between you and it, and I cannot undo it.
- **I run only the calls you can approve in the app.** I do not run a connector call that needs your approval until you give it. A connector that a connected app added starts switched off and signed out, and only you can sign in and switch it on in Besidka, on the screen that asks for your consent.
- **I do not check, endorse or control any server, preset or registry entry.** The presets (GitHub, Notion, Linear and Atlassian) are a convenience, not a partnership, and the registry copy is not reviewed by me. I am not responsible for what a server does with the data it receives, or for what it sends back, which can be wrong, harmful or written to steer the model.
- **No guarantee.** A server or a preset can stop working, change its tools or refuse Besidka at any time, and I may change or remove connectors as I may any part of the free service (see [Availability and changes to the service](#availability-and-changes-to-the-service)). I may also refuse a server or switch a connector off if it looks unsafe or abusive.
- **You can disconnect at any time.** Disconnecting, or deleting a connector, stops any further calls and removes your sign-in details from Besidka. It does not undo what a server already received or did.
- **Names belong to their owners.** GitHub, Notion, Linear, Atlassian and every other name are the marks of their owners, and I am not affiliated with them.
- **Your other responsibilities stay.** What a connector reads or writes through your account is your use of Besidka, so [Other people's data](#other-peoples-data) and [What you may not do](#what-you-may-not-do) apply.

## Besidka's own tools

If you switch on Besidka tools in Labs, the AI model in your chats can use tools that read or change your own Besidka data. How they work and what happens to your data is in the [Privacy Policy](/privacy-policy#besidkas-own-tools-in-your-chats).

- **What a tool does to your data is your action.** When a call you approved, or set to Always allow, or allowed for a chat, deletes, changes or publishes something in your chats, files, projects or artifacts, you did it. Check the arguments in an approval before you allow it. A tool you set to Always allow, including one that deletes, shares or rewrites instructions, runs without asking again, so allow only what you are comfortable with. This does not apply where a tool did something other than what the request showed, or failed because of a fault in Besidka. I do not restore individual items that a tool deleted (see [Liability](#liability)).
- **A link a tool makes is your link.** A public link to an artifact that a tool made follows the rules in [Artifact links](#artifact-links), and so do you.
- **The model can be wrong or steered.** It can misread what you asked, and text it read from the web, a file, a skill or a connector can steer it. That is why changes ask you by default.
- **No guarantee.** I may change or remove these tools as I may any part of the free service (see [Availability and changes to the service](#availability-and-changes-to-the-service)).

## Google Drive, Gmail and Calendar

You can connect your Google account so that you can attach files from Google Drive and, if you want, let the AI model in your chats use tools in your Google Drive, Gmail and Google Calendar, either through Besidka's Google client or through a Google client of your own. You switch them on in Labs. How they work and what happens to your data is in the [Privacy Policy](/privacy-policy#google-drive-gmail-and-calendar).

- **Google's terms apply to your use of Google.** Your Google account, and everything Besidka does in it on your behalf, is also governed by your terms with Google. Breaking them is between you and Google, but it can also mean Besidka stops working for you.
- **Your own Google client is your responsibility.** If you connect through your own client, the Google Cloud project, its sign-in client, its consent screen and its compliance with Google's API terms and policies are yours, not mine. Name the consent screen so that it shows that the client is yours and is used for Besidka, for example "Anna's client for Besidka" with your own name, and never so that it looks as if Google or I made it. Keep the client secret safe, grant only the access you need, and rotate or delete the secret if you have any doubt.
- **A license to use besidka.com in your own client.** For your own client only, or the client an [organization](#organizations) registered for its members, I give you an explicit license to use the besidka.com domain in it: as its authorized redirect URI (the address Besidka shows you), as an authorized JavaScript origin if your setup needs one, as an authorized domain of your Google Cloud project, as the home page on its consent screen, and with links to the [Privacy Policy](/privacy-policy) and these terms as its privacy policy and terms of service. You do not need to verify besidka.com in Google Search Console for this, unless you submit your app for Google's verification. This license is only for using your own client with Besidka, it implies no endorsement of or affiliation with you or your project, and I may withdraw it at any time, for example by switching the own-client way of connecting off.
- **What Besidka does and never does in Google.** Besidka creates Gmail drafts but never sends an email; you send a draft yourself. It creates calendar events without guests, so no one is invited. It never deletes, trashes, copies or shares anything in your Google Drive, and it renames and moves only items you own that are not shared.
- **What a call creates in Google is your action.** When a Google tool call you approved, or set to Always allow, creates a draft, an event, a file or a folder, or renames or moves an item, that is your action, in your own Google account, provided Besidka carried out what the approval card or the tool setting described. Check the card before you allow a call. A tool set to Always allow runs without asking, also after the model read mail or files that other people wrote, so allow only what you are comfortable with. I cannot undo what was done in Google.
- **Not a backup.** Besidka does not back up your chats or files to Google Drive. Saving to Drive is one file at a time, when you ask for it.
- **I may switch it off.** I may switch Google features, or the own-client way of connecting, off for everyone or for one account, for example if Google objects, if it looks unsafe or abusive, or if Google's terms change. I may also change or remove them as any part of the free service (see [Availability and changes to the service](#availability-and-changes-to-the-service)).
- **Names belong to Google.** "Google Drive", "Gmail" and "Google Calendar" are trademarks of Google LLC. Besidka is not made, endorsed or sponsored by Google, and I am not affiliated with it.
- **Your other responsibilities stay.** What you bring into a chat from Google is your use of Besidka, so [Other people's data](#other-peoples-data) and [What you may not do](#what-you-may-not-do) apply.

## Skills

A skill is a set of instructions, with optional files and scripts, that the AI model in your chats can follow. A command is a skill you run yourself by typing `/` and its name. How skills work and what happens to your data is in the [Privacy Policy](/privacy-policy#skills).

- **You need the right to use what you add.** Create, paste or import only skills you have the right to use and to store. Besidka refuses a skill whose license forbids copying it or using it outside a named service, and asks you to confirm your right when a skill states no license, but it cannot judge every license, so the choice and the responsibility stay yours.
- **The built-in commands show estimates.** `/cost` and `/stats` are my estimates from the prices I know. Your provider's bill is the authoritative one, and I do not guarantee that the figures are right.
- **I do not review skills.** Besidka's checks point at passages worth a second look. They do not tell you that a skill is safe, legal or correct. A skill can steer the model, and what the model then does in your chats is your use of Besidka. Read a skill before you switch it on.
- **Scripts run in your own provider account.** If you allow a skill's scripts, they run in the code sandbox of your own Anthropic account, under Anthropic's terms and usage policy, like any other code you run there (see [You need your own API key](#you-need-your-own-api-key)), and [What you may not do](#what-you-may-not-do) applies to them.
- **Skills are private.** I do not publish, share or list your skills, and there is no marketplace.
- **I may disable a skill** that breaks the law or these terms, or puts the service or other people at risk. I tell you why with a [statement of reasons](#statement-of-reasons). Anyone can report a skill they believe is illegal, as described under [Reporting illegal content](#reporting-illegal-content).

## Organizations

An organization is a space that several people use together, for example the people of a company. At first, only accounts I choose can create one or join one. What it means for your data is in the [Privacy Policy](/privacy-policy#organizations).

### Who speaks for an organization

- **Owners** can do everything in it: hand it over, delete it, and choose other owners and admins. **Admins** manage its members, keys, connectors and rules, except what only an owner may change. **Members** use it.
- By creating an organization you confirm that you may act for the company or group behind it, and you accept these terms for it. The same goes for everybody who becomes an owner later. If there is no company or other legal person behind it, its owners are the organization together.
- What an owner or admin sets or approves there is the decision of the organization. I follow it, and I do not settle disputes inside an organization.
- Using Besidka inside your own company is not reselling it, so [What you may not do](#what-you-may-not-do) allows it.

### Who pays

- The organization pays its AI providers, AI gateways, search providers and connectors directly, under its own accounts, for everything its members do with its keys and shared accounts. It never pays me.
- A monthly limit for a member is counted from my estimates, and it is checked before a request starts. A request that already runs can end above it, and requests sent at the same moment do not count each other, so the cost can go well over a small limit. The bill of the provider is what counts, so the organization should set a spending limit there too.
- If the organization lets members use their own keys, each member pays for those requests.

### What belongs to whom

- **Your work stays yours to open.** Your chats, projects, files, documents, artifacts and memory in an organization are private to you until you share them. Owners and admins cannot open them in Besidka.
- **Shared projects belong to the organization.** By adding a file, a note, a document, an artifact, an instruction or a memory entry to a shared project, or by sharing a project that has them, you give it to the organization for its use, also after you leave or delete your account. Your copyright and your contract with your employer stay as they are.
- **Copies stay.** A colleague can make a private copy of what you showed them. The copy is theirs, and it does not close when you stop sharing.
- Between you and the organization, its own rules and your contract with it say who owns the work.

### Joining and leaving

- You join only by your own action: you accept an invitation, ask to join with your work email, or sign in with your company account or connect it. Before that, Besidka shows what the organization will see.
- You can leave at any time, unless you are its only owner. An owner or admin can remove you.
- When you leave or are removed, you can no longer open what you have there. It stays stored and comes back if you join again, unless an owner deletes it. So save what you need, and may take with you, before you leave.

### What owners and admins promise

If you are an owner or admin, you make sure for the organization that:

- **People know.** Its members, and other people whose data it brings in, are told what the organization does with their data, as the law requires.
- **It may give the access it gives.** The keys, shared accounts, apps, servers and gateways are its own to use, and the services allow it. With one account for everyone, all who use the connector see what that account sees, so give it no more access than they all may have.
- **Watching people is lawful.** Usage figures and records sent to a monitoring service show how each person works. Use them only as employment and data protection law allows, and tell people first where the law asks for it.
- **Company sign-in is safe.** Whoever manages the identity provider can sign in as the people who use it, also to their personal space in Besidka. You do not use that to open anybody's personal space.
- **Domains, names and logos are its own.** It adds only domains it controls, and a name and logo it may use.
- **Two-factor codes, invitations and roles are handled with care,** and people who left are removed.

### Ending an organization

- An owner can delete the organization at any time. Everything in it closes at once and is then deleted. I cannot restore it.
- I may block a feature for an organization, lower its limits, or suspend it, if it breaks the law or these terms, or puts the service or other people at risk. I tell its owners why with a [statement of reasons](#statement-of-reasons). A suspension deletes nothing, and people can still leave.
- If I stop offering organizations, I give notice and time to get the data out, as under [Availability and changes to the service](#availability-and-changes-to-the-service).

### Data processing for an organization

This part is the contract between the organization, as controller, and me, as processor, that GDPR Art. 28(3) asks for. It applies from the moment the organization is created until all of its data is deleted. If it conflicts with another part of these terms, this part goes first.

**1. What I process.**

- **Subject and purpose:** running Besidka for the organization: storing, showing, sharing and deleting its content, sending requests to the services it chose, and managing its members, limits and settings.
- **Nature:** storage, transmission, display, counting, deletion.
- **Data:** names, email addresses, roles, ids at its identity provider, invitations and requests, usage figures, histories of changes, sign-in details for connectors and Google, and whatever people write, say, upload or bring in through connectors, which can include special categories of data (GDPR Art. 9).
- **People:** members, former members, invited people, people who ask to join, and anybody named in the content.
- **Duration:** while the organization exists, and until deletion ends as described in point 9.

For the account, sign-in, consents, security, logs, abuse limits and reports of each person I am the controller myself, as the [Privacy Policy](/privacy-policy#organizations) says.

**2. Instructions.** I process this data only on the documented instructions of the organization, including with regard to transfers of personal data to a third country or an international organization. These are these terms, the settings its owners and admins choose, and what its members do in the app. I also process it where EU or member state law requires it, and then I tell the organization first, unless that law forbids it. The organization does not instruct me to show the private content of a member to its owners, admins or anybody else, and Besidka has no function for that. I tell the organization at once if I think an instruction breaks data protection law, and I may wait with it until this is settled.

**3. Confidentiality.** Only I have access to the systems. If that ever changes, whoever gets access is bound to secrecy first. I do not read the content of an organization, except where it asks me to, where a report or an authority requires it, or where I must to fix a security problem.

**4. Security.** I take the measures that GDPR Art. 32 requires, among them encrypted traffic, encrypted keys and secrets, a check of membership and role on every request, two-factor authentication for owners and admins, and logs without content. The [Privacy Policy](/privacy-policy#security) lists them. I may change them if the protection does not get weaker.

**5. Other processors.** The organization agrees that I use:

- **Cloudflare**, in the EU and the US, for hosting, database, files, email and delivery;
- **Axiom**, in the US, for operational logs. I am the controller of these logs, and I name it here because they can hold the numbers of an organization and its members.

I have a data processing contract with each of them that asks for the same protection, and I answer for what they do as for my own work. I tell the owners by email or in the app at least 30 days before I add or replace one. If the organization objects for a good reason and I cannot avoid the change, it can delete the organization before the change starts.

**6. Services the organization chooses.** AI providers, AI gateways, search providers, TypeSafe AI, connectors, Google, the identity provider and the monitoring service get data because the organization, or a member with its permission, chose them and holds an account there. They are not my processors. The organization makes its own agreements with them.

**7. Other countries.** Cloudflare is certified under the EU-US Data Privacy Framework, and my contract with Axiom has the Standard Contractual Clauses. For the services in point 6, the organization makes sure that the transfer is lawful. If the organization itself is in a country outside the EEA without an adequacy decision, and the GDPR requires a safeguard for what I send back to it, Module Four of the Standard Contractual Clauses (Decision (EU) 2021/914) applies between us, with Polish law and Polish courts and with the list above as the description of the transfer.

**8. Help.** As far as I can, I help the organization answer people who use their rights, and with its duties under GDPR Arts. 32 to 36, such as an impact assessment. Members can see, change and delete most of their content themselves. The organization instructs me to answer a member directly when they ask for a copy or the deletion of their own private content. Other requests I pass on to the organization. If I learn of a personal data breach that affects its data, I tell its owners by email without undue delay, with what I know about what happened, whose data it concerns, the likely results and what I am doing.

**9. The end.** An owner decides when the data is deleted, by deleting parts of it or the whole organization. If the organization wants a copy of its own data first, such as its members, usage, histories and shared projects, an owner asks me before deleting it, and each member can save their own content. After the organization is deleted, an hourly job deletes the rest of its data. Copies stay up to 30 days in [backups](/privacy-policy#backups), and an encrypted Anthropic key up to a week if it is still needed to delete copies of skills. What EU or member state law, or an order of an authority, requires me to keep, I keep only for that.

**10. Proof and audits.** I give the organization the information it needs to show that these duties are met. It can check them, itself or through an auditor who is bound to secrecy, normally by written questions first, after notice of 30 days and at most once a year, or sooner after a breach or when an authority asks for it. An audit must not give access to the data of other people.

**11. Liability.** The [Liability](#liability) section applies between the organization and me. It does not limit what a person can claim under GDPR Art. 82, or a duty that the GDPR puts on either of us.

## Sensitive information

You may share sensitive information about yourself in Besidka, such as details of your health or your beliefs, if you want the assistant's help with it. Before you do, know what happens to it:

- It is stored with the rest of the chat and sent to the AI provider, AI gateway or search provider you chose, and to TypeSafe AI if you added a key and left a check on, under your own account with them. On a free Google Gemini key outside the EEA, Switzerland and the UK, Google may keep it and let human reviewers read it, and Exa states it uses the search queries it receives to train its models. I cannot undo that.
- I store and send it only with your explicit consent, which I ask for in the app, separately from these terms. The [Privacy Policy](/privacy-policy#sensitive-information-in-your-chats) explains it, including how to withdraw it. If you do not give that consent, or you withdraw it, you can still read, export and delete your data, but you cannot send new messages or add new content.
- In an [organization](#organizations), the organization needs its own lawful basis for the sensitive information of its people and of others. My request for your consent stays as it is.
- A connector server is not one of these providers. Each connector has its own consent, on its connect screen, for the sensitive information you send it and get back from it.
- Please take particular care with other people's sensitive information, and with anything about criminal offenses; see [Other people's data](#other-peoples-data).

I do not read your chats. What the app does with chat content beyond storing and sending it, such as memory and looking up your earlier chats, is described in the [Privacy Policy](/privacy-policy). None of it is used to make decisions about you.

## Other people's data

If you put someone else's personal data into a chat, you are responsible for having a lawful reason to do that. In an [organization](#organizations), the organization is responsible for it, and you follow its rules. The same goes for what a connector brings into your chat from a service you connected, such as the people named in your notes or tickets, and for what your model sends to the connector, and for what you bring in from Google, such as the people who write to you, the guests of your events and the people named in your documents, and for what you create in Google with it. If you then publish that chat with a share link, you are responsible for that publication too — see below. Memory never keeps sensitive information about anyone, you or other people; see the [Privacy Policy](/privacy-policy#memory).

The same goes for voice input: record only your own message. If other people can be heard, you are responsible for having a lawful reason to send their voices and words to your provider. Do not use voice input to record a conversation you are not part of or to record people secretly; in Poland that can be a crime (Criminal Code, art. 267 § 3), and elsewhere other rules may apply.

It also goes for voice chats, where the microphone stays open until you mute it or end the voice chat. Do not run one where other people can be heard without a lawful reason, and do not use one to listen to a conversation you are not part of.

The same goes for deep research: do not use it to collect information about a private person unless you have a lawful reason to. [What you may not do](#what-you-may-not-do) already rules out stalking and doxxing, and that includes research for it.

Results from Brave Search or Exa reach you under your own agreement with that company. Keep to its rules when you use them: do not build a database from the results, resell or republish them in bulk, or train an AI model on them.

## Your content

You keep all rights in what you write and upload. I claim no ownership of it.

To run the service, I need a **narrow, limited permission** from you. You grant me a non-exclusive, royalty-free license, limited strictly to operating the service for you, to:

1. store your content and serve it back to you;
2. transmit your content to the AI provider you chose, or through the AI gateway you chose, using your key, so it can answer, including your memory, project knowledge, skills and excerpts of your earlier chats; copy the files of a skill to your own Anthropic account when you allow its scripts; transmit the recordings you make with voice input to the speech-to-text service of your AI provider, using your key, and put the text it returns into your message box; transmit the text of a reply you have read aloud to the provider or gateway of the voice you picked, using your key, and play the sound it returns; in a voice chat without a live voice model, do both with what you say and with the answers; transmit chat text to the model you chose for memory, using your key, when memory is written from your chats as described in the [Privacy Policy](/privacy-policy#memory); and transmit the search queries your model writes from it to the search provider you turned on, using your key; transmit the text the TypeSafe AI checks you left on need to TypeSafe AI, using your key, as described in the [Privacy Policy](/privacy-policy#typesafe-ai-checks);
3. keep the memory entries and project knowledge you create or allow, and use them as context for your own later chats; and
4. render your content on a share page or an artifact link **that you yourself created**, and in a chat you shared, also to the colleagues you share with in an [organization](#organizations), for as long as that share or link is active, and run the artifacts in it in a sealed frame for the people who open it.

That is the whole license. It is not perpetual, not transferable and not for any other purpose. It ends for any given content when you delete that content or your account. For content that belongs to an [organization](#organizations), the organization gives me this permission for its members, and it ends when the content or the organization is deleted. Where these four points speak of your key, that is the key of the organization there. I do not use your content to train models, to advertise, or to build any other product.

The rights of an AI provider, an AI gateway, a search provider or TypeSafe AI over what you send it come from **your** agreement with that company, not from this license.

## Share links

Sharing a chat is optional, off by default, and you switch it on per chat. When you create a share, everything extra on it starts off: search indexing, files and generated images, message metadata, your name and avatar, and branching. You switch on only what you want to show. Shares created earlier keep the settings saved with them. Before you share, be clear about what it means.

- **Anyone with the link can read the chat, without an account.** An unlisted URL is not access control. Publish nothing you would not put on a public page.
- **Indexing by search engines is a separate opt-in.** A share is not indexable unless you turn that on too.
- You choose an expiry (1 hour, 1 day, 1 week, 1 month, 1 year, or never; it starts at never) and you can revoke a share at any time.
- Per-share switches control whether files and generated images, message metadata and your name and avatar are visible. Each starts off. Tool calls are always stripped out. If you show your avatar, it is delivered through besidka.com.
- If you turn **branching** on ("let others copy"), a signed-in visitor can copy the shared conversation into their own account and carry on from it. Their copy is theirs; revoking your share does not delete it.

### What you promise when you publish a chat

By turning a share on, you confirm that:

- you have the right to publish everything in that chat, including any content the model produced from material you supplied; and
- you have a lawful basis to publish **any third party's personal data** that appears in it, and you have considered whether you should be publishing it at all.

### Artifact links

An artifact is a page, component, diagram or document that the assistant, or an AI app you connected, made for you. You can publish one with its own link. At first, only accounts I invite can publish them. How an artifact runs and what is stored is in the [Privacy Policy](/privacy-policy#artifacts).

- **Anyone with the link can open the artifact, without an account.** It is never offered to search engines for indexing, and there is no switch to change that.
- Every public artifact page says that the artifact was made by AI for a Besidka user and was not reviewed by me, and has a **Report** button that anyone can use.
- You choose an expiry (1 hour, 1 day, 1 week, 1 month, 1 year, or never) and whether the link shows the latest version or a fixed one, and you can revoke a link at any time.
- A public link is view only: visitors cannot save progress or use AI features through it.
- A link that an AI app created through your account expires within 30 days. You remain responsible for it as if you had created it.
- If you share a chat, the artifacts in it can be opened by anyone who has the chat link.

### What you promise when you publish an artifact

By creating an artifact link, or by sharing a chat that contains an artifact, you confirm that:

- you have the right to publish everything in the artifact, including what the model produced from material you supplied;
- you have a lawful basis to publish **any third party's personal data** in it;
- the artifact does none of the things listed under [What you may not do](#what-you-may-not-do).

### Revoking is not undoing

Revoking a share or an artifact link stops access through me immediately. Revoking a chat share also deletes its record; a revoked artifact link stays listed with the artifact until you delete the artifact. It cannot recall search-engine caches, web archives, screenshots, downloads, branch copies or anything that was scraped while the link was live. I take the reasonable steps in my control; I cannot promise a published chat becomes unseen.

## Reporting illegal content

Anyone — user or not — can tell me about content on Besidka they believe is illegal. That includes a skill stored in someone's account, although skills are private, so I can act only on what a report lets me find. Besidka hosts content that users choose to publish, through share links and artifact links. I voluntarily follow the notice-and-action rules of the Digital Services Act (Arts. 11, 12, 14, 16, 17 and 18): a single point of contact, reports by email or by form, a decision by a person, and a statement of reasons when I act.

**Send reports to :privacy-email-link{}.** The mailbox is read by a person — it is not a bot-only address. For an artifact, you can also use the **Report** button on its public page, or next to it in a shared chat. The form fills in the address for you and asks for the reason: child sexual abuse material, terrorist content, a threat to someone's life or safety, phishing or fraud, copyright, privacy, other illegal content, harmful content, or something else. If you are not signed in, it also runs a bot check from Cloudflare.

If the Digital Services Act applies to Besidka, that same address is my single point of contact under its Articles 11 and 12, and I use it that way in any case:

- **for users, and for anyone else reporting content;** and
- **for Member State authorities, the European Commission and the European Board for Digital Services.**

I accept reports and communications in **English or Polish**.

**Terrorist content.** I do not allow terrorist content, as Regulation (EU) 2021/784 defines it, anywhere on Besidka. The same address is my contact point for removal orders under that regulation, in English or Polish. I act on a removal order within one hour of receiving it, as the regulation requires, and if I cannot, I tell the authority why without undue delay; I keep the removed content and the records about it for six months after the removal, as it also requires; and I tell the user who published it, unless the authority tells me not to.

### What to put in a report

To let me act quickly, please include:

1. A clear explanation of **why you believe the content is illegal**.
2. The **exact URL** (or URLs) of the content. For a shared chat, that is the share link; for an artifact, the artifact link (the report form fills it in).
3. Your **name and email address**. You may leave them out only if the report concerns child sexual abuse material.
4. A statement, made in good faith, that the information in your report is **accurate and complete**.

### What I do with a report

I confirm I received your report, review it, and decide without undue delay whether the content stays up, is removed or is disabled. I tell you the outcome and how you can challenge it in court. Decisions are made by a person, not automatically. Reports about a threat to someone's life or safety and about terrorist content are handled first. Removing an artifact disables it and all its links, including inside shared chats; it is not deleted, so that I can answer a challenge or an authority.

If your report concerns a **crime involving a threat to someone's life or safety**, I will inform the relevant authorities.

Please do not send reports you know to be false. Reports that are manifestly unfounded and repeated may be ignored.

### Statement of reasons

If I remove or disable your content, restrict its visibility, suspend a share link or an artifact link, take down an artifact, stop you from publishing artifacts, suspend an organization or block a feature for it, or suspend or terminate your account, I will send you a **statement of reasons**. For an organization, it goes to its owners. It will say what I did and to which content, why I did it — the legal ground or the rule in these terms I relied on — the facts I relied on, whether automated means were used, and how you can challenge the decision, including in court.

I will not send it where the law forbids it, or where I have no way to contact you.

I do not publish transparency reports and I do not run a formal internal complaint-handling system. If you disagree with a decision, reply to the statement of reasons and a person will look at it again, and your right to go to court is unaffected.

## Copyright complaints

If you hold the rights in a work and believe something on Besidka infringes them, send a copyright notice to **:privacy-email-link{}**. It goes through the same process as a report of illegal content above, and I will tell the user who published the content what I did and why. The elements below are modeled on United States law (17 U.S.C. § 512), so a notice written for it works here too. I have not designated an agent with the US Copyright Office and do not claim the US safe harbor; every notice is handled by the process described here.

### What a copyright notice must contain

A notice needs all of these, so I can act on it:

1. Your physical or electronic signature, as the owner of the right or as a person authorized to act for the owner.
2. Which copyrighted work you say is infringed.
3. Which material you say infringes it, and its **exact URL on besidka.com**, with enough detail for me to find it. For a shared chat, that is the share link; for an artifact, the artifact link.
4. Your name and email address, and, if you act for the owner, the owner's name.
5. A statement that you believe in good faith that the use is not authorized by the copyright owner, its agent or the law.
6. A statement that the information in the notice is accurate and that you are the owner of the right or authorized to act for the owner.

If a notice is missing something, I may ask you to complete it before I act.

### What I do with a notice

If a notice is valid, I remove the material or disable access to it promptly, and I tell the user who published it. I also send them a statement of reasons, as described above.

### If you think a removal was a mistake

If your content was removed because of a copyright notice and you believe that was a mistake or that the material was misidentified, reply to the statement of reasons, or write to **:privacy-email-link{}**, with the link to the material and your reasons. A person will look at it again. If I restore the material, I tell the person who sent the notice. I give them your name or contact details only if you agree.

### Repeat infringers

If a user repeatedly publishes material that I have removed on copyright notices, I may restrict sharing for that account or suspend or terminate it. I send a statement of reasons each time. A notice that was withdrawn or that turned out to be mistaken does not count.

### False notices

A notice that you know contains false statements can make you liable for the damage it causes, for example under 17 U.S.C. § 512(f) in the United States. Please do not send one.

## Content moderation

I do not read your private chats and I do not run automated scanning of chat content for moderation. No automatic system reports what you write to me or to anyone else, and none decides anything about your account.

Besidka has a few automatic checks on content. None of them is moderation: none reports anything, and none acts on you or your account.

- **The memory check.** Before text is saved to memory, it is checked so that sensitive topics and never-stored items such as card numbers are kept out, and never-stored items are removed from chat text before it is sent to the memory model. It only decides what memory may keep.
- **The optional TypeSafe AI checks,** which run only if you add a TypeSafe AI key and leave them on. They decide whether to search the web, whether memory is worth generating from a chat, how search results are ordered, whether to warn you about personal data before you share a chat, and whether a project file or a search result looks like hidden instructions aimed at the AI. A flagged project file waits for your review and a flagged search result is left out of the model's context, but nothing is deleted, nothing is reported to anyone, and there is no effect on your account.
- **Skill checks.** When you add or review a skill, Besidka points at passages worth a second look and refuses a license that forbids copying. They report nothing and only inform your choice.
- **Artifact safety checks.** Before you publish an artifact, Besidka looks for emails, phone numbers and similar identifiers and warns you; it never blocks you. When an artifact tries to navigate its frame to another address, Besidka blocks it, closes the frame for the person viewing it and shows an error. It records only that this happened, by the artifact's id, and it does not take the artifact down.

Moderation is therefore **reactive**. I act on reports, on notices from authorities, and on things I notice while running the service. When I act, I may remove or disable specific content, revoke a share link, take down an artifact and its links, disable a skill, restrict a feature for an account or an organization, suspend an organization, or suspend or terminate an account for serious or repeated breaches of these terms. I aim to act proportionately, and I send a statement of reasons as described above.

## Availability and changes to the service

- **There is no uptime guarantee.** This is a free service run by one person. It may be slow, unavailable, or interrupted for maintenance, and features may change or be removed.
- The service depends on third parties (Cloudflare, your AI provider, and any AI gateway, search provider or TypeSafe AI you use). If they have an outage or change their terms, Besidka is affected.
- **I may discontinue the free hosted service.** If I do, I will give you notice in the app and a reasonable period to get your data out before it is deleted, and I will tell you where to find the source code so you can host it yourself.

## Changes to these terms

If I change these terms in a way that matters to you (a **material change**), I email every account with a verified email address that exists when the notice is published (if you sign up after that, you agree to the new text) and show a notice in the app. I publish the notice on this page and in the app first, at least **30 days** before the change takes effect (**14** when the law or security requires it, with the reason), and I say what changes and when. Emails go out from then on; I send a limited number a day, so yours can arrive a few days after publication. This email is a notice about a change to these terms, not marketing, so it has no unsubscribe link.

If you do not accept the new terms, you can stop using the service and delete your account before they take effect. Continuing to use the service after the change takes effect means you accept it.

Typo fixes, formatting, updated contact details and clarifications that do not affect your rights or obligations take effect when published, and I only update the date at the top.

### Change history

The change history lists every material change to these terms, with the date I announced it and the date it takes effect.

::legal-change-history{document="terms-of-use"}
::

## Open source, self-hosting and the Besidka name

Besidka's source code is published under the **MIT license**. You are free to use, modify and self-host it on those terms.

Two things follow that people often get wrong:

1. **The MIT license covers the source code, not this hosted service.** The MIT "AS IS" disclaimer applies to the code you obtain under that license. It does not disclaim anything about the service at besidka.com. My disclaimers for the service are the ones set out below, and they are subject to the mandatory law described there.
2. **The MIT license does not license the "Besidka" name, logo or brand.** You may run your own copy; please do not present it as being Besidka, or use the name or logo in a way that suggests I run it or endorse it.

If you self-host, you are the operator: your users' data is yours to protect, these terms do not apply to your deployment, and you must write your own.

## Disclaimers

To the extent the law allows, the hosted service is provided **as it is and as available**, and I give no warranty that it will be uninterrupted, error-free, secure, or fit for a particular purpose, and no warranty about the accuracy, completeness or usefulness of AI output.

Nothing in this section excludes or limits anything that cannot lawfully be excluded or limited, and it does not take away any statutory right you have that applies to you regardless of what these terms say.

## Liability

I limit my liability **only as far as the law allows** — and no further.

**I am always fully liable, without any limit, for:**

- harm I cause **intentionally**;
- harm I cause by **gross negligence**;
- **death or personal injury**; and
- anything else where the law does not permit liability to be limited or excluded.

Polish law is explicit on the first of these: under Art. 473 § 2 of the Civil Code (Kodeks cywilny), any provision purporting to exclude liability for damage caused intentionally is void. So that provision does not exist here.

Subject to the above, and to the extent the law allows, I am not liable for:

- loss or corruption of data, beyond restoring from my routine backups;
- decisions you take, or content you publish, based on AI output;
- what your AI provider or AI gateway does with your prompts, what your search provider does with your search queries, what TypeSafe AI does with the text its checks receive, what a connector server does with the data it receives or what a call you approved does in a connected service or in your Google account, or what any of them charges your account;
- what an [organization](#organizations), its owners, admins or members do with the access they have, or what its identity provider, its own servers or its monitoring service do;
- unavailability of the service or of a third party it depends on; or
- consequences of a share link you created, once the content has been public.

Nothing here limits what a person can claim under GDPR Art. 82, from me or from an organization.

**Nothing in these terms limits or excludes any right or remedy that cannot lawfully be limited or excluded.** If a court finds any limitation here unenforceable, it is reduced to what is enforceable and the rest stands.

## Governing law and where to go to court

These terms are governed by **Polish law**.

That choice of law is not a way to strip protections from you. To the extent the consumer rules apply to you as someone habitually resident in another EU or EEA country, Art. 6(2) of the Rome I Regulation applies: choosing Polish law cannot deprive you of the protection of the mandatory rules of the country where you habitually live, and those rules apply where they are more favorable to you.

If you live in the EU or EEA, you can bring a dispute in the courts of your own country, and I will not argue that you had to go to Poland.

I would much rather sort a problem out by email first. Write to **:privacy-email-link{}**.

## Contact

One address covers everything in these terms except help with the app itself — general questions, privacy and data protection requests, reports of illegal content, and inquiries from authorities:

**:privacy-email-link{}**

For help with the app itself, for example a reply that stops or a connector that does not work, write to **[support@besidka.com](mailto:support@besidka.com)**. You can paste the debug info Besidka gives you for a chat; the [Privacy Policy](/privacy-policy#support-requests) says what it holds and how I handle it.

See also the [Privacy Policy](/privacy-policy) and the [Cookie Policy](/cookie-policy).
