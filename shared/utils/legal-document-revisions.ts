import type { LegalDocumentId } from '#shared/utils/legal-notices'

export type LegalRevisionClassification = 'material' | 'minor'

export interface LegalDocumentRevision {
  hash: string
  classification: LegalRevisionClassification
  noticeId?: string
  note: string
}

export const LEGAL_DOCUMENT_REVISIONS = {
  'privacy-policy': {
    hash: '254fbfac5000f3cf9db7323c45ebb4591c5553f4b3829e7cb4a6305cdc244c94',
    classification: 'material',
    noticeId: '2026-11-support-requests',
    note: 'Support requests (new purpose): support@besidka.com, the debug '
      + 'block from get_debug_info and Copy debug info, lookup by ids in D1 '
      + 'and Axiom, the chat itself only on request or with agreement, '
      + 'basis 6(1)(b) or (f), closed plus 12 months. New recipient: Google '
      + '(Gmail), the owner\'s personal mailbox every besidka.com alias is '
      + 'forwarded to, with US transfer under the DPF. Read your chats now '
      + 'also covers debug details, chat cost and usage statistics '
      + '(get_debug_info, get_chat_cost, get_usage_stats). Body still '
      + 'includes the 2026-12-code-and-documents changes, effective '
      + '2026-12-19. Owner approved the notice and its dates in chat on '
      + '2026-11-20. '
      + 'CONNECTORS (C-10, BES-257): the section Connectors you '
      + 'add, the recipient row, the transfer paragraph (explicit consent '
      + 'per connector, Art. 49(1)(a)), the legal-basis and retention rows '
      + '(tool-call log 90 days, registry copy) and the registry copy are '
      + 'judged MATERIAL (new purpose, new recipient category, new '
      + 'transfer, new retention) and are NOT described by the notice id on '
      + 'this record. No notice exists for connectors: '
      + 'announcing them is the owner\'s decision in /admin/legal. '
      + 'PHASE 4 LEGAL BATCH (2026-11-16): the new Skills section (sources, '
      + 'GitHub import, what is kept, catalog and text to the chat\'s '
      + 'provider, never public, scripts copied to the user\'s Anthropic '
      + 'workspace and deleted again), TypeSafe AI skill screening and the '
      + 'eighth, opt-in Skill selection check, connector modes (Auto, Always '
      + 'on, Manual) with the catalog sent to the provider, per-tool modes, '
      + 'the 30-day tool snapshot and the anonymous directory requests, with '
      + 'the matching recipient, transfer, logging, retention and deletion '
      + 'rows, and the paragraph on other people in a skill. Judged MATERIAL under WP260 (new purposes, new recipients '
      + 'GitHub and the Anthropic workspace copy, new retention) and NOT '
      + 'described by the notice id on this record. Owner decision of '
      + '2026-11-16: updated without notice emails, no LEGAL_NOTICES entry '
      + 'and no consent version bump. '
      + 'MERGE OF MAIN (2026-11-22): the connector approval paragraphs follow '
      + 'the owner decision of 2026-11-20 (a tool the user allowed runs '
      + 'without asking after content from another source and in the delete '
      + 'and share group, tools grouped by kind, long tasks in up to 10 '
      + 'rounds while the chat is open); part of the connectors text above '
      + 'and NOT described by the notice id on this record. After review: a '
      + 'tool the server labels read-only runs without asking on that '
      + 'unverifiable label, images connector tools return are kept with '
      + 'the chat as files, connector consent is withdrawn in the '
      + 'connector\'s settings, and support emails are an eighth limit of '
      + 'account deletion; also NOT described by that notice id, which is '
      + 'provisional. TIME ZONE (2026-11-28): one sentence says the '
      + 'browser\'s time zone goes with every message inside the instructions '
      + 'sent to the provider and is not stored; a minor clarification '
      + '(owner, 2026-11-28). SAVED PROGRESS THROUGH LINKS (BES-506, '
      + '2026-11-29): saving progress is no longer offered through a public '
      + 'link (owner decision: shared artifacts are for showing), so the text '
      + 'now says progress is saved only in your own artifacts and a link '
      + 'viewer keeps state in page memory; a narrowing '
      + 'of processing (no new purpose, recipient, transfer or retention), '
      + 'drafted for the owner\'s review, with no LEGAL_NOTICES entry and no '
      + 'consent version bump. VIEW-ONLY LINKS (BES-506, 2026-11-29, owner '
      + 'decision): AI features are no longer offered through a public link '
      + 'either, so the switch text is replaced by one line saying a public '
      + 'link is view only; AI features run only in your own artifacts. The '
      + 'link limits are stated (10 active per artifact, 25 per account, 10 '
      + 'new in 24 hours). Narrowings, no LEGAL_NOTICES entry.',
  },
  'terms-of-use': {
    hash: 'd58ed1c59e5e4e5a9c70216661c547d54d8b8e36bb9a2350e6c25051bcc2f81d',
    classification: 'material',
    noticeId: '2026-11-support-requests',
    note: 'Contact: support@besidka.com for help with the app, with a link '
      + 'to the Privacy Policy support section; the privacy address stays '
      + 'the single address for everything else. Body still includes the '
      + '2026-12-code-and-documents changes, effective 2026-12-19. Owner '
      + 'approved the notice and its dates in chat on 2026-11-20.'
      + ' CONNECTORS (C-10, BES-257): the Connectors section and edits to '
      + 'the key, sensitive-information, other-people\'s-data and liability '
      + 'sections (new duties for the account a user gives a connector, a '
      + 'call the user approved is the user\'s action, and more not-liable '
      + 'items) are judged MATERIAL and are NOT described by the notice id '
      + 'on this record. No notice exists for '
      + 'connectors: announcing them is the owner\'s decision in '
      + '/admin/legal. PHASE 4 LEGAL BATCH (2026-11-16): a new Skills '
      + 'section (right to use what you create, paste or import, no review '
      + 'by Besidka, scripts under the provider\'s terms, private skills, '
      + 'the power to disable a skill with a statement of reasons, '
      + 'reporting), a What you may not do item, skills in the Your content '
      + 'license and a skill check under Content moderation. Judged '
      + 'MATERIAL (new obligations on users) and NOT described by the '
      + 'notice id on this record. Owner decision of 2026-11-16: updated '
      + 'without notice emails, no LEGAL_NOTICES entry and no consent '
      + 'version bump. MERGE OF MAIN (2026-11-22): the Connectors section '
      + 'says an allowed tool, including one that deletes or shares, runs '
      + 'without asking even after outside text in the same message (owner '
      + 'decision of 2026-11-20); NOT described by the notice id on this '
      + 'record, which is provisional. After review, Who I am and Contact '
      + 'say the privacy address covers everything except help with the '
      + 'app, which has the support address (a clarification of the '
      + 'support text). BES-506 (2026-11-29): the two switches for link '
      + 'viewers (saved progress, AI features) are gone, so the text says a '
      + 'public link is view only and the promise about visitors\' AI '
      + 'requests is removed; narrowings, no LEGAL_NOTICES entry.',
  },
  'cookie-policy': {
    hash: 'edb5c547abde099c2bb023172e07c204df630c7537d7fd86f6b12543695ce2e2',
    classification: 'minor',
    note: 'Turnstile also on the artifact report form for signed-out '
      + 'visitors (same bot-protection purpose and recipient), the '
      + 'artifacts:auto-opened and artifacts:share-return sessionStorage '
      + 'rows, and no Web Analytics on public artifact pages; no new '
      + 'cookie, purpose or recipient.'
      + ' Latest edit is spelling only (British variants changed to '
      + 'American English), with no change of meaning, so it adds no '
      + 'new classification. BES-506 (2026-11-29): the artifacts:share-return '
      + 'sessionStorage row is removed because the sign-in return flow it '
      + 'served is gone; a narrowing, no LEGAL_NOTICES entry.'
      + ' BES-495 (2026-11-29): a necessary google-drive-pick-draft '
      + 'session storage row that keeps an unsent message and its '
      + 'attached files for at most about 15 minutes during the Google '
      + 'Drive redirect picker, removed on return, sign-out or tab close, '
      + 'browser only; same purpose as chat_input_backup, no new cookie '
      + 'category, purpose or recipient.',
  },
} as const satisfies Record<LegalDocumentId, LegalDocumentRevision>
