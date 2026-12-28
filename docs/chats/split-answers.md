# Answers that arrive in pieces (BES-851)

## The problem

Claude ends a text block and starts a new one before and after every phrase it
cites from web search, also in the middle of a sentence or a list item. The AI
SDK makes one text part from each block, so one answer is saved like this:

| Part | Text | Citations |
|---|---|---|
| 1 | `- **Taste.** Ribeye is richer, striploin has ` | no |
| 2 | `a more direct taste of beef` | yes |
| 3 | `.\n- **Texture.** ` | no |

The chat page rendered every part as its own Markdown. The cited phrase left its
list item, and the full stop stood alone on a line. A copy, a voice and an
export put an empty line between the pieces.

In production on 2026-12-28 every pair of neighboring text parts (1,568 pairs in
84 answers) had citations of Claude on one side. The other providers send one
text part for one answer.

## The fix

`joinSplitAnswerText(parts)` in `shared/utils/split-answer-text.ts` joins such
neighbors without adding anything: the pieces already hold their spaces and line
breaks. The saved parts do not change, so chats saved before the fix read right
too, and the citations of each phrase stay in the database.

Two texts are joined when only sources stand between them and

- one of them has citations of Claude, or
- the second one is still being written and has no metadata. Claude sends the
  citations at the end of a block, so without this rule a cited phrase would
  jump out of its line and back while it streams.

A tool call, reasoning, a new step, a card, an error and a failure notice keep
texts apart. Pasted texts of a user have no citations, so they stay apart too.

The citations must survive wherever a reply is saved or sent again:

- **A dropped connection.** The page asks again and the server replays the saved
  reply (`replay-persisted-assistant.ts`). The replay sends the metadata of a
  text with its end, as the provider does. Without it the answer falls into
  pieces until a reload.
- **A stopped or interrupted reply.** A phrase that was cut while it was being
  written never gets its citations, and its state changes to `done` when it is
  saved. `mergeCutAnswerText(parts)` puts it into the text before it first
  (`stopped-replies.ts`, `interrupted-parts.ts`). A reply saved this way before
  the fix keeps the cut phrase apart, because nothing tells it from a separate
  text.

## Who calls it

Call it wherever the text parts of a saved or streamed reply become text: the
chat page and its Copy, read aloud, voice chats, the export of a report, the
chat context of a deep research, chat search, memory, the MCP server.

Call it **before** tool parts are filtered out, because they keep two texts
apart. That is why a shared chat gets joined parts from the server
(`filterPublicParts`) and its page does not join them again.
