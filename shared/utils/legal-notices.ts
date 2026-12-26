export type LegalDocumentId
  = | 'privacy-policy'
    | 'terms-of-use'
    | 'cookie-policy'

export interface LegalNotice {
  id: string
  documents: readonly LegalDocumentId[]
  publishedAt: string
  sendFrom: string
  effectiveAt: string
  shortNoticeReason?: string
  alreadyAvailable?: boolean
  summary: readonly string[]
}

export const LEGAL_DOCUMENT_IDS = [
  'privacy-policy',
  'terms-of-use',
  'cookie-policy',
] as const satisfies readonly LegalDocumentId[]

export const STANDARD_NOTICE_DAYS = 30

export const SHORT_NOTICE_DAYS = 14

export const NOTICE_ACTIVE_AFTER_EFFECTIVE_DAYS = 14

export const SEND_WINDOW_BUFFER_DAYS = 3

const MILLISECONDS_PER_DAY = 86_400_000

export const LEGAL_NOTICES = [
  {
    id: '2026-11-legal-notices',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-10-31T06:00:00Z',
    sendFrom: '2026-10-31T09:00:00Z',
    effectiveAt: '2026-12-04',
    alreadyAvailable: true,
    summary: [
      'I now tell you about significant changes to my legal pages by email '
      + 'and with a notice in the app, at least 30 days before they take '
      + 'effect (14 days, with the reason, when the law or security '
      + 'requires it). Typo fixes and clarifications that do not change '
      + 'what I do take effect when published and only update the date.',
      'Connected AI apps such as Claude can now be given more permissions, '
      + 'including changing your chats, files and settings and, as a '
      + 'separate permission, deleting your data. The change and delete '
      + 'permissions are off until you tick them. Apps you connected '
      + 'earlier keep what you approved and have to ask you for the new '
      + 'permissions.',
      'You can remove single permissions from a connected app, or '
      + 'disconnect it, at any time in Profile → Connected apps. It takes '
      + 'effect on the app\'s next request.',
      'Each project has its own switch for automatic memory updates. It '
      + 'can follow your account setting, be turned on or be turned off for '
      + 'that project, independently of your account setting. Updates run '
      + 'on your own API key and only cover messages written after you '
      + 'turn them on. Nothing is turned on for you.',
      'I delete the approval of a connected app automatically when it has '
      + 'no live token and the app has not been used for 30 days.',
    ],
  },
  {
    id: '2026-11-experimental-features',
    documents: ['privacy-policy'],
    publishedAt: '2026-11-15T06:00:00Z',
    sendFrom: '2026-11-15T09:00:00Z',
    effectiveAt: '2026-12-19',
    summary: [
      'New features can reach a share of accounts first. Which accounts '
      + 'are chosen is random, worked out from the account number and a '
      + 'random value kept for each feature: nothing about you, such as your '
      + 'country, your email address or how you use Besidka, plays a part. '
      + 'For features that do not use your API keys I may also show '
      + 'different versions to compare them. Both start no earlier than '
      + '19 December 2026.',
      'I keep a record of the roles and features I set for your account by '
      + 'hand, and of which features that use your keys you switched on '
      + 'yourself on the new Labs page. A feature that uses your keys never '
      + 'switches on without your own switch.',
      'Changes to feature access are logged for 12 months. If you delete '
      + 'your account, your account id and the notes are removed from that '
      + 'log. Short log lines about these decisions and changes are kept for '
      + '30 days.',
      'Rollouts, version tests and the change log rest on my legitimate '
      + 'interests: releasing features safely and learning which version '
      + 'works. You can object to rollouts and version tests at any time by '
      + 'email, and with a switch on the Labs page once it is there. You '
      + 'keep any feature I turned on for you by hand.',
    ],
  },
  {
    id: '2026-12-artifacts',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-11-15T07:00:00Z',
    sendFrom: '2026-11-15T10:00:00Z',
    effectiveAt: '2026-12-19',
    summary: [
      'Artifacts: the assistant, or an AI app you connect, can make pages, '
      + 'interactive components, diagrams and documents that run in a sealed '
      + 'frame next to the chat. I keep every version until you delete the '
      + 'artifact or your account. Deleting a chat keeps its artifacts. Later '
      + 'messages in the chat send its artifacts to the chat\'s AI provider. '
      + 'They reach accounts step by step, first by hand to me and to testers.',
      'You can publish an artifact by link. Anyone with the link can open '
      + 'it without an account, search engines never index it, and the page '
      + 'says it was made by AI and not reviewed by me. Links an AI app '
      + 'creates expire within 30 days. At first only accounts I invite can '
      + 'publish artifacts.',
      'If its author allows it, a signed-in visitor can save progress in an '
      + 'artifact and let it ask an AI model with their own API key after '
      + 'confirming the request. The author never sees saved progress in '
      + 'Besidka, but the artifact\'s own code does. I store neither the '
      + 'request nor the answer. Both features start only after I ask for '
      + 'your consent to a text that names them.',
      'Anyone can report an artifact with a form on its page. The Terms '
      + 'now forbid artifacts that imitate a sign-in or payment form, ask '
      + 'visitors for passwords, payment details, who they are or how to '
      + 'contact them, redirect them, try to spend their keys, are aimed at '
      + 'children under 13 or serve as website hosting.',
      'The Terms also say how I handle removal orders for terrorist content '
      + '(within one hour, and the removed content kept for six months as the '
      + 'law requires). Reports about an artifact are kept for 12 months after '
      + 'they are closed, also after the artifact or the account is deleted.',
    ],
  },
  {
    id: '2026-12-code-and-documents',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-11-15T08:00:00Z',
    sendFrom: '2026-11-15T11:00:00Z',
    effectiveAt: '2026-12-19',
    summary: [
      'The Terms now forbid using Besidka to write or run code that '
      + 'attacks systems: no malware, no denial-of-service attacks or '
      + 'botnets, no bypassing security controls without permission, and no '
      + 'attacks on critical infrastructure such as energy, water, transport, '
      + 'health or communications networks. This follows the usage '
      + 'policies of Anthropic and OpenAI for code run on your key.',
      'If you turn on Run code, the code runs at your own AI provider, on '
      + 'your key, and the provider\'s usage policy applies to you directly. '
      + 'I do not run the code and I cannot see or cap what it costs. '
      + 'Anthropic\'s document skills, if I offer them, are Anthropic\'s, '
      + 'under your own agreement with Anthropic. I do not license or '
      + 'distribute them.',
      'Documents (PDF, Word, PowerPoint and Excel files) and code results '
      + 'are AI output that I do not check, so check them before you use '
      + 'them. A file the assistant makes carries a machine-readable mark '
      + 'with the model\'s name and no personal details. The mark can be '
      + 'missing, or lost when a file is re-saved, printed or copied.',
      'Documents and Run code reach accounts step by step, starting with '
      + 'my own account and testers. The new rules apply from 19 December '
      + '2026.',
      'The Privacy Policy now describes documents and Run code. A document '
      + 'is stored as an outline plus a file and is deleted with the file and '
      + 'with the chat it was made in. When you use Run code, your attached '
      + 'files go to your provider\'s sandbox for that turn. When the reply '
      + 'ends I delete the files I uploaded, the files the sandbox made and, '
      + 'at OpenAI, the container. If a reply is cut off, the upload expires '
      + 'within an hour, while files the Anthropic sandbox made stay in your '
      + 'Anthropic account until you delete them there. The '
      + 'provider may keep some data for up to 30 days, for example '
      + 'Anthropic container data and OpenAI abuse logs.',
    ],
  },
  {
    id: '2026-11-support-requests',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-11-21T08:00:00Z',
    sendFrom: '2026-11-21T11:00:00Z',
    effectiveAt: '2026-12-25',
    alreadyAvailable: true,
    summary: [
      'You can now write to support@besidka.com for help with the app. '
      + 'Privacy requests and reports still go to the privacy address.',
      'Besidka can give you debug info for a chat: ids, statuses, error '
      + 'codes and counts, never your messages. If you paste it into a '
      + 'support email, I use the ids to find what went wrong in my '
      + 'database and logs, and I open the chat itself only if you ask me '
      + 'to or agree.',
      'Support emails are kept until the matter is closed and then for 12 '
      + 'months. They are not deleted with your account; ask me to delete '
      + 'them sooner.',
      'Every email you send to a besidka.com address reaches my personal '
      + 'Gmail mailbox through Cloudflare Email Routing. Google may process '
      + 'it in the United States, under the EU–US Data Privacy Framework.',
      'A connected AI app that may read your chats can now also read a '
      + 'chat\'s debug details, its estimated cost and your usage '
      + 'statistics (models, tokens, estimated spend, active days).',
    ],
  },
  {
    id: '2026-12-google-connectors-skills',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-11-29T20:00:00Z',
    sendFrom: '2026-11-29T20:00:00Z',
    effectiveAt: '2027-01-02',
    alreadyAvailable: true,
    summary: [
      'You can connect Google Drive to attach files you pick in Google\'s '
      + 'file picker. With your own Google Cloud client you can also let the '
      + 'assistant search and read your Gmail and Drive, write Gmail drafts, '
      + 'add Calendar events without guests and create, rename and move '
      + 'files in your Drive. Nothing is read before you connect, and '
      + 'Besidka never sends email.',
      'Google data goes only to the AI provider you chose for that chat, and '
      + 'only to providers that do not train on it: DeepSeek\'s and Moonshot '
      + 'AI\'s own services are blocked, and Gemini only on a paid key. A '
      + 'chat keeps references to what the Google tools read, plus the '
      + 'model\'s replies and the drafts, events and files you approved. I '
      + 'follow Google\'s Limited Use requirements.',
      'If you use your own Google client, the Google Cloud project, its '
      + 'consent screen and Google\'s terms for it are your responsibility. '
      + 'The Terms give you a license to point it at besidka.com.',
      'When you disconnect Google, or Google stops accepting the connection, '
      + 'I revoke it and delete the tokens and the copies of your Drive '
      + 'files.',
      'Connectors: you can add a remote server whose tools your chats can '
      + 'use. I send it the tool calls your model writes only after you agree '
      + 'on a screen that names the server, and I keep a log of the calls, '
      + 'without their content, for 90 days.',
      'Skills: instructions you write or import for the model to follow. '
      + 'Their names and descriptions go to the provider of your chat, and a '
      + 'skill\'s scripts are copied to your own Anthropic account only if '
      + 'you allow them. Your chats can also use tools that read or change '
      + 'your Besidka data, if you switch them on in Labs.',
    ],
  },
  {
    id: '2026-12-google-files-run-code',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-01T09:00:00Z',
    sendFrom: '2026-12-01T09:00:00Z',
    effectiveAt: '2027-01-04',
    alreadyAvailable: true,
    summary: [
      'Google Docs, Sheets and Slides you attach from Google Drive now '
      + 'arrive as Word, Excel and PowerPoint files. The model reads the '
      + 'text I extract from them, as for files you upload.',
      'Run code now works in a chat whose Google content is only files you '
      + 'attached yourself. Those files go to the code sandbox of the AI '
      + 'provider of that chat (Anthropic, OpenAI or Google, and only '
      + 'providers already allowed to receive Google data), with your own '
      + 'key, for that message. Once a Google tool has read your Gmail, '
      + 'searched your Drive or read your Calendar in the chat, Run code '
      + 'stays off.',
      'I delete the files I uploaded and the files the sandbox made when '
      + 'the reply ends. Anthropic keeps container data for up to 30 days '
      + 'with no way to delete it, OpenAI discards a container after 20 '
      + 'minutes without use, and Google does not say how long its sandbox '
      + 'keeps data.',
      'The assistant can save a file to your Drive as a Google Sheet, Doc '
      + 'or Slides file, in the same folder as the original when that folder '
      + 'is yours and not shared. It never overwrites, deletes or shares '
      + 'anything in your Drive.',
    ],
  },
  {
    id: '2026-12-google-docs-edit',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-09T09:00:00Z',
    sendFrom: '2026-12-09T09:00:00Z',
    effectiveAt: '2027-01-12',
    summary: [
      'Besidka can now suggest changes in a Google Doc you own and picked, '
      + 'with your approval each time. See the Privacy Policy.',
      'This works only for Google Docs you own that are not shared with '
      + 'anyone. Changes arrive as suggestions that you accept or reject in '
      + 'Google Docs.',
      'Only if you approve it separately, after a warning, Besidka can '
      + 'replace the whole content of such a document. The old content stays '
      + 'in the document\'s version history, and Besidka still never '
      + 'deletes, trashes, copies or shares anything in your Drive.',
    ],
  },
  {
    id: '2026-12-voice-input',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-14T15:00:00Z',
    sendFrom: '2026-12-14T15:00:00Z',
    effectiveAt: '2027-01-17',
    alreadyAvailable: true,
    summary: [
      'You can now dictate a message with your own OpenAI or Google key. '
      + 'See the Privacy Policy.',
      'Your browser records only while you dictate. Each phrase goes once '
      + 'to your provider\'s speech-to-text service and comes back as text '
      + 'you can check before sending. Besidka does not store the recording.',
      'Your voice is never used to identify you. A recording can pick up '
      + 'people near you, so record only your own message.',
    ],
  },
  {
    id: '2026-12-feedback',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-14T21:00:00Z',
    sendFrom: '2026-12-14T21:00:00Z',
    effectiveAt: '2027-01-17',
    alreadyAvailable: true,
    summary: [
      'Feedback and ratings. You can now rate Besidka from 1 to 5 stars and '
      + 'send feedback with screenshots from the Help page, the app menu, a '
      + 'chat or a connected AI app.',
      'I keep what you send and a history of your rating changes. '
      + 'Screenshots are deleted 90 days after the matter is closed.',
      'The feedback form runs Cloudflare\'s Turnstile bot check. Details are '
      + 'in the Privacy Policy.',
      'The admin area. I can now look at an account\'s storage plan, how it '
      + 'signs in, counts of what it holds and its message stats, never its '
      + 'content, and set its plan. Details are in the Privacy Policy.',
    ],
  },
  {
    id: '2026-12-voice-input-providers',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-15T09:00:00Z',
    sendFrom: '2026-12-15T09:00:00Z',
    effectiveAt: '2027-01-18',
    alreadyAvailable: true,
    summary: [
      'Voice input now also works with your own xAI, DeepSeek or Qwen key, '
      + 'and with voice models under your own Vercel AI Gateway, OpenRouter '
      + 'or Cloudflare AI Gateway account. "Automatic" never picks a gateway.',
      'DeepSeek (China) and Qwen (Singapore) get your recordings only after a '
      + 'separate consent for voice. Your chat consent does not cover voice, '
      + 'and you can withdraw it on the Security page.',
      'As before, Besidka does not store the recording, and your voice is '
      + 'never used to identify you. See the Privacy Policy.',
    ],
  },
  {
    id: '2026-12-deep-research',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-12-25T15:00:00Z',
    sendFrom: '2026-12-25T15:00:00Z',
    effectiveAt: '2027-01-28',
    alreadyAvailable: true,
    summary: [
      'Deep research now works with almost any chat model you pick, on your '
      + 'own AI key. It searches with your Exa or Brave Search key, or with '
      + 'the built-in search of the model\'s provider. It is off until you '
      + 'turn it on in Labs.',
      'It runs in the background and goes on after you close the page. You '
      + 'see an estimate first, and a cost limit when the price is known.',
      'Your question goes to the model you pick, together with the last '
      + 'messages before it when you ask inside a chat. Its search queries go '
      + 'to Exa, Brave or the provider of the model. Besidka keeps the report '
      + 'and its links, not the text of the pages.',
      'The Terms of Use now say not to research private persons without a '
      + 'lawful reason.',
    ],
  },
  {
    id: '2026-12-voice-chats',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-12-25T20:00:00Z',
    sendFrom: '2026-12-25T20:00:00Z',
    effectiveAt: '2027-01-31',
    alreadyAvailable: true,
    summary: [
      'Voice chats. You can now talk with the model you picked and hear its '
      + 'answer, with your own OpenAI, Google or xAI key or your own Vercel AI '
      + 'Gateway account. They are off until you turn them on in Labs.',
      'Your voice goes straight from your browser to the voice provider you '
      + 'picked: OpenAI, Google or xAI, or through Vercel AI Gateway to '
      + 'OpenAI. It also gets the last messages of the chat, the answers and '
      + 'short notes on how the work goes, also when your chat model is of '
      + 'another provider. Besidka never receives the sound.',
      'The microphone stays open until you mute it or the voice chat ends, so '
      + 'it can pick up people near you. Your voice is never used to identify '
      + 'you. See the Privacy Policy.',
    ],
  },
  {
    id: '2026-12-google-edits-skill-scripts',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-26T00:00:00Z',
    sendFrom: '2026-12-26T00:00:00Z',
    effectiveAt: '2027-01-31',
    alreadyAvailable: true,
    summary: [
      'Editing Google files. The assistant can now change a Google Doc or a '
      + 'Google Sheet that you picked and own and that is not shared with '
      + 'anyone. Changes to a Doc arrive as suggestions, or replace the whole '
      + 'content if you approve that separately. Cells of a Sheet change '
      + 'directly. The old content stays in the version history.',
      'Each change asks you first. Only if you use your own Google client can '
      + 'you set these tools to Always allow. The text and the cells of a '
      + 'change stay in the chat.',
      'Skill scripts. A Claude model can now run the scripts of a skill in '
      + 'Anthropic\'s code sandbox, on your own Anthropic key. This is off '
      + 'until you turn it on in Labs. Besidka then copies the files of the '
      + 'skills you allow to your own Anthropic account.',
      'In a chat that holds Google data, the assistant can change one of your '
      + 'skills after you approve the exact new text. See the Privacy Policy.',
    ],
  },
  {
    id: '2026-12-artifact-progress-ai',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-12-26T08:00:00Z',
    sendFrom: '2026-12-26T08:00:00Z',
    effectiveAt: '2027-02-01',
    alreadyAvailable: true,
    summary: [
      'Saved progress. Your own artifacts, such as a quiz, can now save what '
      + 'you enter. Nothing is saved until you give a separate consent. If you '
      + 'withdraw it, Besidka deletes everything your artifacts saved.',
      'AI requests from artifacts. Your own artifacts can now ask an AI model '
      + 'with your own provider key, or with an AI gateway if you pick one. '
      + 'This is off until you turn it on in Labs. You see the first request, '
      + 'give a separate consent and allow it. Besidka stores neither the '
      + 'request nor the answer.',
      'You can withdraw each consent on its own in Profile, Security, Privacy '
      + '& consent. See the Privacy Policy.',
    ],
  },
  {
    id: '2026-12-google-shared-doc-suggestions',
    documents: ['privacy-policy'],
    publishedAt: '2026-12-26T14:00:00Z',
    sendFrom: '2026-12-26T14:00:00Z',
    effectiveAt: '2027-02-02',
    alreadyAvailable: true,
    summary: [
      'Shared Google Docs. The assistant can now suggest changes in a Google '
      + 'Doc you picked that is shared or belongs to someone else, if Google '
      + 'lets you comment on it or edit it. It never changes the text '
      + 'directly and never replaces the document.',
      'Everyone who can comment on or edit the document can see the '
      + 'suggestions with your name, and Google may email its owner. The '
      + 'owner or an editor accepts or rejects them.',
      'Besidka asks you every time, also with your own Google client. The '
      + 'texts of a change stay in your chat. See the Privacy Policy.',
    ],
  },
  {
    id: '2026-12-read-aloud',
    documents: ['privacy-policy', 'terms-of-use'],
    publishedAt: '2026-12-26T19:15:00Z',
    sendFrom: '2026-12-26T19:15:00Z',
    effectiveAt: '2027-02-03',
    alreadyAvailable: true,
    summary: [
      'Read aloud. You can now have a reply read to you when you ask for it. '
      + 'A voice of your device reads it, and the text goes nowhere. If you '
      + 'have a key for a voice of OpenAI, Google or xAI, or pick a voice of '
      + 'DeepSeek, Qwen or a gateway, the text of the reply goes to that '
      + 'provider, also when another provider wrote it. Besidka asks you '
      + 'before the first time.',
      'Voice chats without a live voice model. If you turned on voice chats '
      + 'in Labs, they now also work with your voice input model and your '
      + 'read aloud voice. Then your phrases go through Besidka to the '
      + 'provider or gateway of your voice input model, and the answers to '
      + 'that of the voice. Besidka names both before the first one.',
      'Besidka does not store the sound. DeepSeek and Qwen need your separate '
      + 'consent. See the Privacy Policy.',
    ],
  },
] as const satisfies readonly LegalNotice[]

export function parseNoticeInstant(value: string): number {
  return Date.parse(value)
}

export function parseNoticeEffectiveInstant(effectiveAt: string): number {
  return Date.parse(`${effectiveAt}T00:00:00Z`)
}

export function getNoticeLeadDays(notice: LegalNotice): number {
  return (
    parseNoticeEffectiveInstant(notice.effectiveAt)
    - parseNoticeInstant(notice.publishedAt)
  ) / MILLISECONDS_PER_DAY
}

export function getRequiredNoticeDays(notice: LegalNotice): number {
  return notice.shortNoticeReason ? SHORT_NOTICE_DAYS : STANDARD_NOTICE_DAYS
}

export function getNoticeSendLeadDays(notice: LegalNotice): number {
  return (
    parseNoticeEffectiveInstant(notice.effectiveAt)
    - parseNoticeInstant(notice.sendFrom)
  ) / MILLISECONDS_PER_DAY
}

export function getRequiredNoticeSendLeadDays(notice: LegalNotice): number {
  return getRequiredNoticeDays(notice) + SEND_WINDOW_BUFFER_DAYS
}

export function isLegalNoticePublished(
  notice: LegalNotice,
  now: Date,
): boolean {
  return parseNoticeInstant(notice.publishedAt) <= now.getTime()
}

export function isLegalNoticeActive(notice: LegalNotice, now: Date): boolean {
  const activeUntil = parseNoticeEffectiveInstant(notice.effectiveAt)
    + NOTICE_ACTIVE_AFTER_EFFECTIVE_DAYS * MILLISECONDS_PER_DAY

  return isLegalNoticePublished(notice, now) && now.getTime() < activeUntil
}

export function getLatestLegalNotice(
  now: Date,
  notices: readonly LegalNotice[] = LEGAL_NOTICES,
): LegalNotice | null {
  const published = notices.filter((notice) => {
    return isLegalNoticePublished(notice, now)
  })

  return published.at(-1) ?? null
}

export function getActiveLegalNotices(
  now: Date,
  notices: readonly LegalNotice[] = LEGAL_NOTICES,
): LegalNotice[] {
  return notices.filter((notice) => {
    return isLegalNoticeActive(notice, now)
  })
}

export function getLegalNoticeById(
  id: string,
  notices: readonly LegalNotice[] = LEGAL_NOTICES,
): LegalNotice | null {
  return notices.find((notice) => {
    return notice.id === id
  }) ?? null
}

export function isLegalDocumentId(value: unknown): value is LegalDocumentId {
  return typeof value === 'string'
    && (LEGAL_DOCUMENT_IDS as readonly string[]).includes(value)
}
