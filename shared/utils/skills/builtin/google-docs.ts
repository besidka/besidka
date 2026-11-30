import type { BuiltinSkill } from '#shared/utils/skills/builtin/types'

export const googleDocsBuiltinSkill: BuiltinSkill = {
  id: 'builtin:google-docs',
  version: 1,
  title: 'Google Docs',
  summary: 'Edits an attached Google Doc with Run code and saves it back to Drive.',
  name: 'google-docs',
  description:
    'Use when the user attached a Google Doc or .docx file and asks to edit, rewrite, fill in, restructure or restyle it, or to make a document like another one.',
  modelInvocable: true,
  command: 'google-docs',
  argumentHint: 'Say what to change in the attached document',
  files: [
    {
      path: 'SKILL.md',
      content: `---
name: google-docs
description: Use when the user attached a Google Doc or .docx file and asks to edit, rewrite, fill in, restructure or restyle it, or to make a document like another one.
---

# Editing a Google Doc

A Google Doc the user attached reaches you as a real .docx copy of the
file. Edit that copy with Run code, return a new .docx, and offer to save it
back to Google Drive as a Google Doc. Never ask the user to download, export
or re-upload anything by hand.

## 1. Plan from the text, edit the file

The chat may show the document as Markdown. Read it to understand the
structure and to plan the changes. Do not rebuild the document from that
text: the Markdown has no styles, and the file in the sandbox is the source
of truth.

## 2. Find the file in the sandbox

List the working directories first (for example \`/mnt/data\` and the
current directory, recursively), then open the .docx whose name matches the
attachment. A provider may put an id in front of the name. If the file is
not there, say so plainly and continue with section 8.

Check the library before you rely on it:

\`\`\`python
import docx
print(docx.__version__ if hasattr(docx, "__version__") else "ok")
\`\`\`

If the import fails, continue with section 8.

## 3. Open it and look before you edit

\`\`\`python
from docx import Document

doc = Document(path)
for index, paragraph in enumerate(doc.paragraphs):
    print(index, paragraph.style.name, repr(paragraph.text[:80]))
print(len(doc.tables), "tables,", len(doc.sections), "sections")
\`\`\`

Note the styles in use (Title, Heading 1, Normal, List Bullet and so on),
the tables, and the headers and footers of each section.

## 4. Compare with a reference

When the user gives a second document as the example, open it the same way
and compare the heading levels, paragraph styles, fonts, spacing, margins,
page size and table styles. List the differences, then apply the ones the
user asked for, by style name where you can.

## 5. Edit in place

- Change the text inside the existing runs so their formatting stays. When
  a sentence spans several runs, put the new text in the first run and
  empty the others, instead of replacing the paragraph.
- Use the document's own styles for new content: insert a new paragraph
  next to a similar one and give it the same style
  (\`new.style = old.style\`). Do not set fonts by hand when a style exists.
- Keep headings as headings: a heading is a paragraph style, not bold text.
- For a table, edit the text of the existing cells and keep the table
  style. To add a row, copy the last row's XML (\`copy.deepcopy\` of
  \`row._tr\`) and change its text, so the borders and shading come along.
- Leave images, headers, footers, footnotes, comments, fields and section
  settings alone unless the task is about them. python-docx keeps parts it
  does not touch.
- Do not turn on track changes and do not add comments, unless the user
  asks for them. Make the edits directly.
- Do not add links that load content from the internet.

## 6. Save and check

- Save under a new, clear name based on the original, for example
  "Proposal (edited).docx". Never overwrite the input file.
- Save it where the Run code instructions say files are returned to the
  user.
- Reload the saved file and check every paragraph and table cell you
  changed: the text and the style name. Count the paragraphs, tables and
  images before and after, and explain any difference you did not intend.

## 7. Answer

- Link the new file in your reply, by the path the Run code instructions
  give. A file reaches the user only when the reply links it.
- Give a short list of what changed, by section or heading. Mention
  anything you could not keep.
- Offer to save it to Google Drive as a Google Doc next to the original.
  The file is stored only after your reply ends, so you cannot save it in
  the same reply. In the next message, or when the user clicks Save to
  Google Drive on the file, call google__drive_save_file with:
  - fileId: the file_id of the new file from the "Files made in this reply"
    line of your earlier reply (never the attached copy's file_id);
  - convert: true, to make it a Google Doc;
  - nextTo: the file_id of the attached Google copy, so it lands in the same
    Drive folder when Besidka may write there (otherwise in My Drive).
  Saving always makes a new file and never overwrites the original.

## 8. Without Run code

If Run code is off, cannot read the file or cannot return files, build the
document with create_document instead, from the Markdown in the chat. Keep
the heading levels, lists and tables, and tell the user that the styles are
approximate and that images are not carried over. The result can be saved
to Google Drive the same way, with the documentId that create_document
returned instead of fileId.
`,
    },
  ],
}
