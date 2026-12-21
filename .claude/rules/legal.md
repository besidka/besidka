---
paths:
  - 'content/legal/**'
  - 'docs/legal/**'
  - 'docs/legal*.md'
  - 'shared/utils/legal-*.ts'
  - 'shared/utils/account-emails.ts'
  - 'server/utils/legal/**'
  - 'server/db/schemas/legal-*.ts'
  - 'server/plugins/legal-notice-sweep.ts'
  - 'server/api/v1/admin/legal/**'
  - 'server/api/v1/profiles/consent/**'
  - 'shared/utils/features/rollout-gate.ts'
  - 'wrangler.jsonc'
  - 'app/components/Legal/**'
  - 'app/composables/legal-*.ts'
  - 'app/emails/LegalNoticeEmail.vue'
  - 'app/pages/*legal*/**'
  - 'app/pages/admin/legal*'
---

# Legal notices and consent versions

Only the owner may announce a legal change to users. An agent must never, without the owner's explicit approval in chat for that exact change:

- add, schedule or reschedule an entry in `LEGAL_NOTICES` (`shared/utils/legal-notices.ts`), or change its `sendFrom`, `publishedAt` or `effectiveAt`;
- bump `CURRENT_CONSENT_VERSION` or anything else that re-prompts users;
- turn on `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` or send legal notice emails in any other way.

This holds even when a feature is finished, every phase is done, and the legal checklist in `docs/legal.md` says a change is material. Write the Privacy Policy or Terms text, record the hash, and stop: tell the owner that a notice is needed and wait. Do not batch, schedule ahead or "prepare" a notice with a future date either.

Why: on 2026-11-15 three notices that agents had scheduled earlier emailed every user three times in one morning about one Privacy Policy update, and users asked to unsubscribe. The sweep was stopped (#906). Announcing legal changes is the owner's decision, made in the admin area.

The admin area enforces this (BES-396): a notice is emailed only after the owner approves it in `/admin/legal` and while `NUXT_LEGAL_NOTICE_SWEEP_ENABLED` is on, and a `CURRENT_CONSENT_VERSION` bump re-prompts nobody until the owner approves that version there. An agent never approves, withdraws or seeds an approval (`legal_notice_approvals`, `legal_consent_version_approvals`), in code, SQL, a migration or a test fixture that reaches a real database. See `docs/legal.md`, "Owner approval in the admin area".
