import type { BuiltinSkill } from '#shared/utils/skills/builtin/types'

export const googleSheetsBuiltinSkill: BuiltinSkill = {
  id: 'builtin:google-sheets',
  version: 2,
  title: 'Google Sheets',
  summary: 'Edits an attached Google Sheet in place, or with Run code and a new copy in Drive.',
  name: 'google-sheets',
  description:
    'Use when the user attached a Google Sheet or .xlsx file and asks to change, fix, fill in or restyle it, or to build a sheet like another one.',
  modelInvocable: true,
  command: 'google-sheets',
  argumentHint: 'Say what to change in the attached sheet',
  files: [
    {
      path: 'SKILL.md',
      content: `---
name: google-sheets
description: Use when the user attached a Google Sheet or .xlsx file and asks to change, fix, fill in or restyle it, or to build a sheet like another one.
---

# Editing a Google Sheet

First decide whether the original can be changed in place. If the task only
changes values, formulas or number formats of existing cells and
google__sheets_edit is available, use it: read the file with
google__drive_read_file, then send every change in one call. It changes the
original, so make no copy. If it refuses the file (for example a shared Sheet
or an .xlsx file), tell the user why and continue below. If the tool is not
available, say that you cannot change the original here before you make a
copy.

For everything else (new rows, tabs, styles), a Google Sheet the user
attached reaches you as a real .xlsx copy of the file. Edit that copy with Run
code, return a new .xlsx, and offer to save it back to Google Drive as a
Google Sheet. Never ask the user to download, export or re-upload anything by
hand.

## 1. Plan from the text, edit the file

The chat may show a text version of the workbook: a workbook map with the
sheets, values, formulas, number formats and rules. Read it to understand
the task and to plan the changes. Never retype data from it into a new file:
the file in the sandbox is the source of truth.

## 2. Find the file in the sandbox

List the working directories first (for example \`/mnt/data\` and the
current directory, recursively), then open the .xlsx whose name matches the
attachment. A provider may put an id in front of the name. If the file is
not there, say so plainly and continue with section 8.

Check the library before you rely on it:

\`\`\`python
import openpyxl
print(openpyxl.__version__)
\`\`\`

If the import fails, continue with section 8.

## 3. Open it without losing formulas

\`\`\`python
from openpyxl import load_workbook

wb = load_workbook(path)
values = load_workbook(path, data_only=True)
\`\`\`

- Edit \`wb\` only. It keeps every formula as text.
- Use \`values\` only to read what the formulas showed when the file was last
  calculated. Never save \`values\`: saving it replaces every formula with a
  fixed number.
- Before you edit, check what openpyxl cannot keep. Charts, images, shapes,
  slicers and some pivot table features are dropped on save. Look inside the
  file for them (\`xl/charts/\`, \`xl/drawings/\`, \`xl/media/\`,
  \`xl/pivotTables/\` in the zip). If any exist, tell the user what will be
  lost before you go on, and offer to change only the values instead.

## 4. Compare with a reference

When the user gives a second workbook as the example ("make it like this
one"), open it the same way and compare sheet names, header rows, column
widths, number formats, fonts, fills, borders, alignment, frozen panes,
filters and data validation. List the differences first, then fix the ones
the user asked for.

To copy the look of a reference cell, copy its style objects:

\`\`\`python
from copy import copy

target.font = copy(source.font)
target.fill = copy(source.fill)
target.border = copy(source.border)
target.alignment = copy(source.alignment)
target.number_format = source.number_format
target.protection = copy(source.protection)
\`\`\`

## 5. Edit in place

- Change only the cells the task needs. Keep the sheet order, sheet names,
  merged cells, column widths, row heights, frozen panes, filters,
  conditional formatting and data validation.
- Write a formula as a string that starts with "=", for example
  \`ws["D2"] = "=B2*C2"\`. Never paste a computed value over a cell that
  holds a formula.
- When you add rows, copy the formulas and styles of the row above and
  adjust the references. Extend ranges in totals, named ranges and
  conditional formatting that should cover the new rows.
- Keep the number format of every cell you change. A date stays a date, a
  currency stays a currency.
- Do not use functions that fetch data from the internet (IMAGE, IMPORTXML,
  IMPORTHTML, IMPORTDATA, IMPORTFEED, IMPORTRANGE) and do not add links to
  other workbooks. Besidka refuses to turn such a file into a Google Sheet.
- Keep Google Sheets functions that Excel does not know (for example
  ARRAYFORMULA, QUERY, FILTER) exactly as they are written. Google may have
  exported one wrapped as __xludf.DUMMYFUNCTION("..."): leave that formula
  unchanged, Google restores it when the file becomes a Sheet again.

## 6. Save and check

- Save under a new, clear name based on the original, for example
  "Budget 2026 (fixed).xlsx". Never overwrite the input file.
- Save it where the Run code instructions say files are returned to the
  user.
- Reload the saved file and check every cell you changed: the value, the
  formula text and the number format. Formulas have no calculated values
  after openpyxl saves; Google Sheets calculates them when the file is
  opened, so check the formula text, and compute an expected total in Python
  when the user needs the number now.
- Confirm that the sheets you did not touch are unchanged (same names, same
  number of rows and columns).

## 7. Answer

- Link the new file in your reply, by the path the Run code instructions
  give. A file reaches the user only when the reply links it.
- Give a short list of what changed: sheet, cell or range, before and after.
  Mention anything you could not keep.
- Offer to save it to Google Drive as a Google Sheet next to the original.
  The file is stored only after your reply ends, so you cannot save it in
  the same reply. In the next message, or when the user clicks Save to
  Google Drive on the file, call google__drive_save_file with:
  - fileId: the file_id of the new file from the "Files made in this reply"
    line of your earlier reply (never the attached copy's file_id);
  - convert: true, to make it a Google Sheet;
  - nextTo: the file_id of the attached Google copy, so it lands in the same
    Drive folder when Besidka may write there (otherwise in My Drive).
  Saving always makes a new file and never overwrites the original.

## 8. Without Run code

If Run code is off, cannot read the file or cannot return files, build the
workbook with create_document instead. Its xlsx format supports formulas,
basic number formats and simple styles. Rebuild the sheets from the workbook
map, keep every formula as a formula, and tell the user that formatting is
approximate and that charts and images are not carried over. The result can
be saved to Google Drive the same way, with the documentId that
create_document returned instead of fileId.
`,
    },
  ],
}
