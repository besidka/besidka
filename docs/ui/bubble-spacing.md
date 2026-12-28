# Space inside a chat bubble (owner rule)

Every bubble (chat, shared chat, research, approval, home page) follows one
rule, whatever it holds and in any combination (BES-730):

- **16 px from the content to every edge** of the bubble: top, sides, bottom.
- **24 px between any two blocks.** A block is a text, a card, a file, a note,
  Reasoning process, Sources, Export report and so on.
- Texts that follow each other are one text and keep the space of a line,
  because a provider can split one answer into many text parts. The pieces
  of a Claude answer with web search are joined into one text before that
  (`docs/chats/split-answers.md`).

Both spaces are what a person sees: from the letters of a text, or from the
edge of a card, a code block, a button or a badge.

## The bubble owns the space

`.bubble-blocks` in `app/assets/css/main.css` puts the space between its
children. `ChatMessage` and `ContentHomeBubble` have it, so a block **never brings
an outer margin** (`mb-*`, `mt-*`, `my-*`) for the space around it. An empty
wrapper of a message part without a view takes no space.

A block whose box is higher than what it shows names the empty part, and the
bubble takes it back:

| Block | What to set |
|---|---|
| Card, code block, table, button, badge | nothing |
| Markdown text (`.chat-markdown`), text of the home page | nothing, the bubble knows it |
| Any other text with the normal size | `[--block-trim-bottom:0.375rem] [--block-trim-top:0.375rem]` |
| `text-xs` line | `[--block-trim-bottom:0.125rem] [--block-trim-top:0.125rem]` |
| `text-sm` line | `[--block-trim-bottom:0.3125rem] [--block-trim-top:0.3125rem]` |
| A line to tap that opens details | `chat-row` on the block, `chat-row-label` on its `<summary>` |
| Row of ghost buttons only (carousel controls, Cancel) | `[--block-trim-bottom:0.75rem]` |

Set the variable on the direct child of the bubble. It has no effect deeper.

`chat-row` and `chat-row-label` make a row 48 px high on touch around its 16 px
label. Neighboring rows share the space between them, so their tap areas do not
overlap. `--row-open-trim` is the empty line height under the opened content.

A ghost button shows only its icon or text until it is hovered. Its trim leaves
4 px between the hover background and the edge of the bubble, so the text of a
lone Cancel ends at 20 px instead of 16 px.

`--block-space` changes the space above one block. Only a text that goes on
from another text uses it (`getTextContinuations` in
`app/utils/message-part-spacing.ts`).

## A new block in a bubble

1. Give it no outer margins.
2. Add it to the combinations in `tests/e2e/chat/bubble-spacing.spec.ts`. The
   spec measures the top, the bottom and every space between blocks, on a mouse
   and on a touch screen, with closed and open rows.
3. If the spec reports another number, use the table above.
