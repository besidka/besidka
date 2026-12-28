# What a shared chat gives a visitor (BES-854)

Everyone who reads a shared chat gets message parts that went through
`filterPublicParts` in `server/utils/chats/share-public-parts.ts`: the shared
page, its context panel, a branch from it, a share inside an organization and
the personal-data check before sharing.

## The rule

A part is private until its type is in `PUBLIC_PART_TYPES`. Before, the filter
listed what to hide, so a type that nobody thought of was public: the `custom`
part of Claude (`anthropic.message_start`) gave every visitor the model id, the
message id and the token counts, also with message details switched off.

Public types: `text`, `reasoning`, `step-start`, `file`, `source-url`,
`source-document`, `data-artifact`, `data-document`, `data-drive-file` (name
only), `data-research` (without usage) and `data-research-trace`.

A part that stays loses `providerMetadata` and `id`. They hold item ids,
signatures, encrypted reasoning and cited passages, which name the provider and
help only the owner's next request to it. The shared page does not read them.
The split answer of Claude is joined before that, because the join needs the
citations (`docs/chats/split-answers.md`).

A visitor's branch has no such notes either. It loses nothing: the history that
goes to a model never holds them (`docs/chats/model-switch-context.md`).

## Message details

The switch for message details adds `createdAt`, `usage` and `tools` next to
the parts of a message (`server/api/v1/shared/[slug]/index.get.ts`). The parts
are the same with the switch on or off. A research report always shows the model
that wrote it, because its header shows it on the page.

## To add a part type

1. Decide if a visitor may see all of its fields. If not, cut them in
   `toPublicPart`.
2. Add the type to `PUBLIC_PART_TYPES` and a case to
   `tests/unit/server/utils/chats/share-public-parts.spec.ts`.
3. Render it on the shared page.
