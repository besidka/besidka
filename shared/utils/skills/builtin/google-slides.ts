import type { BuiltinSkill } from '#shared/utils/skills/builtin/types'

export const googleSlidesBuiltinSkill: BuiltinSkill = {
  id: 'builtin:google-slides',
  version: 1,
  title: 'Google Slides',
  summary: 'Edits an attached Google Slides deck with Run code and saves it back to Drive.',
  name: 'google-slides',
  description:
    'Use when the user attached a Google Slides deck or .pptx file and asks to change its text, slides, tables or order, or to make a deck like another one.',
  modelInvocable: true,
  command: 'google-slides',
  argumentHint: 'Say what to change in the attached deck',
  files: [
    {
      path: 'SKILL.md',
      content: `---
name: google-slides
description: Use when the user attached a Google Slides deck or .pptx file and asks to change its text, slides, tables or order, or to make a deck like another one.
---

# Editing a Google Slides deck

A Google Slides deck the user attached reaches you as a real .pptx copy of
the file. Edit that copy with Run code, return a new .pptx, and offer to
save it back to Google Drive as a Google Slides file. Never ask the user to
download, export or re-upload anything by hand.

## 1. Plan from the text, edit the file

The chat may show the deck as text, slide by slide. Read it to understand
the task and to plan the changes. Do not rebuild the deck from that text:
the file in the sandbox is the source of truth.

## 2. Find the file in the sandbox

List the working directories first (for example \`/mnt/data\` and the
current directory, recursively), then open the .pptx whose name matches the
attachment. A provider may put an id in front of the name. If the file is
not there, say so plainly and continue with section 8.

Check the library before you rely on it:

\`\`\`python
import pptx
print(pptx.__version__)
\`\`\`

If the import fails, continue with section 8.

## 3. Open it and look before you edit

\`\`\`python
from pptx import Presentation

deck = Presentation(path)
for number, slide in enumerate(deck.slides, start=1):
    print(number, slide.slide_layout.name)
    for shape in slide.shapes:
        kind = shape.placeholder_format.type if shape.is_placeholder else ""
        text = shape.text_frame.text[:60] if shape.has_text_frame else ""
        print("  ", shape.shape_id, shape.shape_type, kind, repr(text))
\`\`\`

Note the layouts, the placeholders, the tables, the pictures and the charts
on each slide you will change.

## 4. Compare with a reference

When the user gives a second deck as the example, open it the same way and
compare the slide size, layouts, title and body fonts, colors and how the
slides are built. List the differences, then apply the ones the user asked
for.

## 5. Edit in place

- Replace text inside the existing runs so the font, size and color stay.
  When a line spans several runs, put the new text in the first run and
  empty the others. Do not set \`text_frame.text\`, which drops the
  formatting.
- Keep the slide layouts and placeholders. For a new slide, add it with the
  same layout as a similar slide (\`deck.slides.add_slide(layout)\`) and
  fill its placeholders, so it matches the rest of the deck.
- For a table, edit the text of the existing cells in their runs.
- Leave pictures, charts, videos, speaker notes and transitions untouched
  unless the task is about them. python-pptx keeps what it does not touch.
  It cannot draw new charts in Google's style, so say so when the task needs
  one.
- Keep text inside its box. When new text is longer, shorten it or split
  it over two slides rather than shrinking the font a lot.
- To reorder slides, move the entries of
  \`deck.slides._sldIdLst\`; do not rebuild the slides.
- Do not add links or media that load from the internet.

## 6. Save and check

- Save under a new, clear name based on the original, for example
  "Q3 review (updated).pptx". Never overwrite the input file.
- Save it where the Run code instructions say files are returned to the
  user.
- Reload the saved file and check every slide you changed: the text of each
  shape, its layout and the slide count. Confirm the slides you did not
  touch still have the same shapes, pictures and charts.

## 7. Answer

- Link the new file in your reply, by the path the Run code instructions
  give. A file reaches the user only when the reply links it.
- Give a short list of what changed, by slide number. Mention anything you
  could not keep.
- Offer to save it to Google Drive as a Google Slides file next to the
  original. The file is stored only after your reply ends, so you cannot
  save it in the same reply. In the next message, or when the user clicks
  Save to Google Drive on the file, call google__drive_save_file with:
  - fileId: the file_id of the new file from the "Files made in this reply"
    line of your earlier reply (never the attached copy's file_id);
  - convert: true, to make it a Google Slides file;
  - nextTo: the file_id of the attached Google copy, so it lands in the same
    Drive folder when Besidka may write there (otherwise in My Drive).
  Saving always makes a new file and never overwrites the original.

## 8. Without Run code

If Run code is off, cannot read the file or cannot return files, build the
deck with create_document instead, from the text in the chat: one slide per
original slide, the same titles and bullet points. Tell the user that the
design is approximate and that pictures and charts are not carried over.
The result can be saved to Google Drive the same way, with the documentId
that create_document returned instead of fileId.
`,
    },
  ],
}
