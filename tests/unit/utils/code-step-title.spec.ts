import { describe, expect, it } from 'vitest'
import timesheetRuns from '../../fixtures/code-execution/openai-timesheet-runs.json'
import {
  CODE_STEP_FILE_NAME_MAX_LENGTH,
  CODE_STEP_SCAN_LINE_MAX_CHARS,
  CODE_STEP_SCAN_MAX_CHARS,
  findCodeFileName,
  getCodeStepTitle,
} from '../../../app/utils/code-step-title'

function titles(code: string, language: 'python' | 'bash' = 'python') {
  return {
    done: getCodeStepTitle(code, language, 'done'),
    pending: getCodeStepTitle(code, language, 'pending'),
  }
}

describe('getCodeStepTitle', () => {
  it.each([
    [
      'an openpyxl load and save',
      [
        'from openpyxl import load_workbook',
        'wb = load_workbook("/mnt/data/budget.xlsx")',
        'wb.save("/mnt/data/budget.xlsx")',
      ].join('\n'),
      'Edited spreadsheet budget.xlsx',
      'Editing spreadsheet budget.xlsx',
    ],
    [
      'a pandas read',
      'import pandas as pd\ndf = pd.read_csv(\'/mnt/data/sales.csv\')\n'
      + 'print(df.head())',
      'Read spreadsheet sales.csv',
      'Reading spreadsheet sales.csv',
    ],
    [
      'a new workbook',
      'from openpyxl import Workbook\nwb = Workbook()\n'
      + 'wb.save("/mnt/data/out/plan.xlsx")',
      'Created spreadsheet plan.xlsx',
      'Creating spreadsheet plan.xlsx',
    ],
    [
      'an edited document',
      'from docx import Document\ndoc = Document("/mnt/data/letter.docx")\n'
      + 'doc.save("/mnt/data/letter.docx")',
      'Edited document letter.docx',
      'Editing document letter.docx',
    ],
    [
      'a new document',
      'import docx\ndoc = docx.Document()\ndoc.save("report.docx")',
      'Created document report.docx',
      'Creating document report.docx',
    ],
    [
      'an edited presentation',
      'from pptx import Presentation\np = Presentation("deck.pptx")',
      'Edited presentation deck.pptx',
      'Editing presentation deck.pptx',
    ],
    [
      'a new presentation',
      'from pptx import Presentation\np = Presentation()\np.save("new.pptx")',
      'Created presentation new.pptx',
      'Creating presentation new.pptx',
    ],
    [
      'a chart',
      'import matplotlib.pyplot as plt\nplt.plot([1, 2])\n'
      + 'plt.savefig("chart.png")',
      'Drew a chart',
      'Drawing a chart',
    ],
    [
      'a listing of the attached files',
      'import os\nprint(os.listdir("/mnt/data"))',
      'Looked at the attached files',
      'Looking at the attached files',
    ],
    [
      'a provider skill file',
      'print(open("/home/oai/skills/docs/SKILL.md").read())',
      'Read the sandbox\'s instructions',
      'Reading the sandbox\'s instructions',
    ],
    [
      'a zip inspection of a workbook',
      'import zipfile\nz = zipfile.ZipFile("book.xlsx")\nprint(z.namelist())',
      'Inspected the spreadsheet\'s structure',
      'Inspecting the spreadsheet\'s structure',
    ],
    [
      'a plain calculation',
      'import math\nprint(math.sqrt(2) * 10)',
      'Calculated',
      'Calculating',
    ],
  ])('names %s', (_name, code, done, pending) => {
    expect(titles(code)).toEqual({ done, pending })
  })

  it('lists files from a shell command on the input folder', () => {
    expect(titles('ls -la $INPUT', 'bash').done)
      .toBe('Looked at the attached files')
  })

  it('takes the first rule that matches', () => {
    const code = [
      'import pandas as pd',
      'import matplotlib.pyplot as plt',
      'df = pd.read_excel("/mnt/data/q3.xlsx")',
      'df.plot()',
    ].join('\n')

    expect(titles(code).done).toBe('Read spreadsheet q3.xlsx')
  })

  it('does not count saving another kind of file as a spreadsheet edit',
    () => {
      const code = [
        'import pandas as pd',
        'from docx import Document',
        'df = pd.read_excel("/mnt/data/q3.xlsx")',
        'doc = Document()',
        'doc.save("/mnt/data/report.docx")',
      ].join('\n')

      expect(titles(code).done).toBe('Read spreadsheet q3.xlsx')
    })

  it('counts a pandas export as a new spreadsheet', () => {
    expect(titles('import pandas as pd\ndf.to_excel("out.xlsx")').done)
      .toBe('Created spreadsheet out.xlsx')
  })

  it('says "a spreadsheet" when the code names no file', () => {
    expect(titles('import pandas as pd\ndf = pd.read_csv(path)').done)
      .toBe('Read a spreadsheet')
  })

  it('falls back to the language when nothing matches', () => {
    expect(titles('import requests\nrequests.get(url)')).toEqual({
      done: 'Ran Python',
      pending: 'Running Python',
    })
    expect(titles('echo hi', 'bash')).toEqual({
      done: 'Ran Bash',
      pending: 'Running Bash',
    })
    expect(getCodeStepTitle('', 'python', 'pending')).toBe('Running Python')
    expect(getCodeStepTitle('x', 'text', 'done')).toBe('Ran code')
  })

  it('does not call file access a calculation', () => {
    expect(titles('print(open("notes.txt").read())').done).toBe('Ran Python')
  })

  it('keeps model-written markup as plain text in the file name', () => {
    const code = 'import pandas as pd\n'
      + 'pd.read_csv("<img src=x onerror=alert(1)>.csv")'

    expect(titles(code).done)
      .toBe('Read spreadsheet <img src=x onerror=alert(1)>.csv')
  })
})

describe('getCodeStepTitle intent comment', () => {
  function done(code: string, language: 'python' | 'bash' = 'python') {
    return getCodeStepTitle(code, language, 'done')
  }

  it('uses a leading comment as the title in every tense', () => {
    const code = '# patch the totals row\nimport zipfile\nz = zipfile.ZipFile(p)'

    expect(titles(code)).toEqual({
      done: 'Patch the totals row',
      pending: 'Patch the totals row',
    })
    expect(getCodeStepTitle(code, 'python', 'failed'))
      .toBe('Failed: Patch the totals row')
  })

  it('skips shebangs, encoding lines, noqa and separators', () => {
    const code = [
      '#!/usr/bin/env python3',
      '# -*- coding: utf-8 -*-',
      '# noqa: E501',
      '# ==========',
      '',
      '# Total the hours per project.',
      'print(1)',
    ].join('\n')

    expect(done(code)).toBe('Total the hours per project')
  })

  it('ignores a comment that is too short or has no letters', () => {
    expect(done('# a\nimport math\nprint(math.pi)')).toBe('Calculated')
    expect(done('# 12345\nimport math\nprint(math.pi)')).toBe('Calculated')
  })

  it('ignores a comment over 80 characters', () => {
    const code = `# ${'word '.repeat(17)}\nimport math\nprint(math.pi)`

    expect(done(code)).toBe('Calculated')
  })

  it('ignores a comment that is not at the top of the code', () => {
    const code = 'import math\n# Add them up\nprint(math.pi)'

    expect(done(code)).toBe('Calculated')
  })

  it('cuts a long comment at 60 characters', () => {
    const title = done(`# ${'abcdefghi '.repeat(7)}\nprint(1)`)

    expect(title.endsWith('…')).toBe(true)
    expect(title.length).toBeLessThanOrEqual(61)
  })

  it('reads a bash comment but not text', () => {
    expect(done('# list the inputs\nls $INPUT', 'bash'))
      .toBe('List the inputs')
    expect(getCodeStepTitle('# note\nx', 'text', 'done')).toBe('Ran code')
  })
})

describe('getCodeStepTitle for the artifact tool', () => {
  const openCode = [
    'from artifact_tool import Blob, SpreadsheetFile',
    'wb = SpreadsheetFile.import_xlsx(Blob.load("/mnt/data/plan.xlsx"))',
  ].join('\n')

  it('says opened for an import and read for an inspect', () => {
    expect(titles(openCode)).toEqual({
      done: 'Opened spreadsheet plan.xlsx',
      pending: 'Opening spreadsheet plan.xlsx',
    })
    expect(titles('wb = SpreadsheetFile.load(p)\nwb.inspect({})\n'
      + 'x = "/mnt/data/plan.xlsx"').done)
      .toBe('Read spreadsheet plan.xlsx')
  })

  it('says saved for an export and edited for an import then export', () => {
    const save = 'wb = SpreadsheetFile(new)\n'
      + 'wb.export_xlsx("/mnt/data/out.xlsx")'

    expect(titles(save).done).toBe('Saved spreadsheet out.xlsx')
    expect(titles(`${openCode}\nwb.export_xlsx("/mnt/data/out.xlsx")`).done)
      .toBe('Edited spreadsheet out.xlsx')
  })

  it('handles documents and presentations by family name', () => {
    expect(titles('d = DocumentFile.import_docx(Blob.load("a.docx"))').done)
      .toBe('Opened document a.docx')
    expect(titles('p = PresentationFile(x)\np.to_pptx("deck.pptx")').done)
      .toBe('Saved presentation deck.pptx')
  })

  it('names the failed tense', () => {
    expect(getCodeStepTitle(openCode, 'python', 'failed'))
      .toBe('Tried to open spreadsheet plan.xlsx')
  })
})

describe('getCodeStepTitle for Office file internals', () => {
  it.each([
    ['a spreadsheet part', 'z.read(\'xl/workbook.xml\')', 'spreadsheet'],
    ['a document part', 'z.read("word/document.xml")', 'document'],
    ['a presentation part', 'z.read(\'ppt/slides/slide1.xml\')', 'presentation'],
  ])('inspects the structure from %s', (_name, code, noun) => {
    expect(titles(code)).toEqual({
      done: `Inspected the ${noun}'s structure`,
      pending: `Inspecting the ${noun}'s structure`,
    })
  })

  it('inspects a zip of a named workbook and a bare zip listing', () => {
    expect(titles('z = zipfile.ZipFile("/mnt/data/a.xlsx")').done)
      .toBe('Inspected the spreadsheet\'s structure')
    expect(titles('z = zipfile.ZipFile(path)\nz.namelist()').done)
      .toBe('Inspected the file\'s structure')
  })

  it('keeps an ordinary zip out of the Office rules', () => {
    expect(titles('import zipfile\nz = zipfile.ZipFile("backup.zip")').done)
      .toBe('Ran Python')
  })

  it('says edited with the output file name when it writes', () => {
    const code = [
      'out = "/mnt/data/plan_fixed.xlsx"',
      'files = {n: zin.read(n) for n in zin.namelist()}',
      'files["xl/worksheets/sheet1.xml"] = b"<x/>"',
      'with zipfile.ZipFile(out, "w") as zout:',
      '    zout.writestr("a", b"b")',
    ].join('\n')

    expect(titles(code)).toEqual({
      done: 'Edited spreadsheet plan_fixed.xlsx',
      pending: 'Editing spreadsheet plan_fixed.xlsx',
    })
    expect(getCodeStepTitle(code, 'python', 'failed'))
      .toBe('Tried to edit spreadsheet plan_fixed.xlsx')
  })

  it('says "a spreadsheet" when the output path is a variable', () => {
    const code = 'x = z.read("xl/a.xml")\nzipfile.ZipFile(out, "w")'

    expect(titles(code).done).toBe('Edited a spreadsheet')
  })

  it('does not show a wildcard as a file name', () => {
    expect(titles('p = glob("/mnt/data/*2026.xlsx")[0]\n'
      + 'z = zipfile.ZipFile(p)').done)
      .toBe('Inspected the spreadsheet\'s structure')
  })

  it('checks the output with testzip or a re-read', () => {
    const verify = 'with zipfile.ZipFile(out) as zf:\n'
      + '    zf.testzip()\n    zf.read("xl/a.xml")'

    expect(titles(verify)).toEqual({
      done: 'Checked the spreadsheet',
      pending: 'Checking the spreadsheet',
    })
    expect(titles('from openpyxl import load_workbook\n'
      + 'out = "/mnt/data/final.xlsx"\nwb = load_workbook(out)').done)
      .toBe('Checked spreadsheet final.xlsx')
    expect(titles('zf.testzip()').done).toBe('Checked the file')
    expect(getCodeStepTitle(verify, 'python', 'failed'))
      .toBe('Tried to check the spreadsheet')
  })
})

describe('getCodeStepTitle for the sandbox instructions', () => {
  it('reads the skills directory listing and files', () => {
    expect(titles('import os\nos.listdir(\'/home/oai/skills\')').done)
      .toBe('Read the sandbox\'s instructions')
    expect(titles('os.listdir("/home/oai/skills/spreadsheets")').done)
      .toBe('Read the sandbox\'s instructions')
  })
})

describe('getCodeStepTitle on a real OpenAI timesheet run', () => {
  const expectedTitles = [
    'Looked at the attached files',
    'Read the sandbox\'s instructions',
    'Read the sandbox\'s instructions',
    'Read the sandbox\'s instructions',
    'Read the sandbox\'s instructions',
    'Read the sandbox\'s instructions',
    'Opened spreadsheet Demo_timesheet_2026-11.xlsx',
    'Inspected the file\'s structure',
    'Inspected the spreadsheet\'s structure',
    'Inspected the spreadsheet\'s structure',
    'Inspected the spreadsheet\'s structure',
    'Inspected the spreadsheet\'s structure',
    'Inspected the spreadsheet\'s structure',
    'Inspected the spreadsheet\'s structure',
    'Edited spreadsheet Demo_timesheet_2026-11_fixed.xlsx',
    'Patch summary formula cached values to the values implied by…',
    'Checked the spreadsheet',
  ]

  it('has one expected title per run', () => {
    expect(expectedTitles).toHaveLength(timesheetRuns.length)
  })

  it('names every run by what it does', () => {
    const actual = timesheetRuns.map((code) => {
      return getCodeStepTitle(code, 'python', 'done')
    })

    expect(actual).toEqual(expectedTitles)
  })

  it('leaves at most one run on a generic title', () => {
    const generic = timesheetRuns.filter((code) => {
      return /^(?:Ran Python|Calculated)$/.test(
        getCodeStepTitle(code, 'python', 'done'),
      )
    })

    expect(generic.length).toBeLessThanOrEqual(1)
  })
})

describe('getCodeStepTitle for a failed run', () => {
  function failed(code: string, language: 'python' | 'bash' = 'python') {
    return getCodeStepTitle(code, language, 'failed')
  }

  it('says what the run tried instead of the done tense', () => {
    const edit = [
      'from openpyxl import load_workbook',
      'wb = load_workbook("/mnt/data/budget.xlsx")',
      'wb.save("/mnt/data/budget.xlsx")',
    ].join('\n')

    expect(failed(edit)).toBe('Tried to edit spreadsheet budget.xlsx')
    expect(failed('import pandas as pd\npd.read_csv("a.csv")'))
      .toBe('Tried to read spreadsheet a.csv')
    expect(failed('from docx import Document\nDocument()'))
      .toBe('Tried to create a document')
    expect(failed('import matplotlib.pyplot as plt\nplt.plot([1])'))
      .toBe('Tried to draw a chart')
    expect(failed('print(1 + 1)')).toBe('Calculation failed')
  })

  it('falls back to a failed run of the language', () => {
    expect(failed('import requests\nrequests.get(url)'))
      .toBe('Python run failed')
    expect(failed('echo hi', 'bash')).toBe('Bash run failed')
    expect(failed('x', 'text')).toBe('code run failed')
  })
})

describe('getCodeStepTitle on hostile code', () => {
  it('reads only the first 20,000 characters', () => {
    const code = `${' '.repeat(CODE_STEP_SCAN_MAX_CHARS)}`
      + 'import pandas as pd\npd.read_csv("late.csv")'

    expect(getCodeStepTitle(code, 'python', 'done')).toBe('Ran Python')
  })

  it('reads only the first 2,000 characters of a line', () => {
    const code = `import pandas as pd\n${'x'.repeat(
      CODE_STEP_SCAN_LINE_MAX_CHARS,
    )}pd.read_csv("late.csv")`

    expect(getCodeStepTitle(code, 'python', 'done'))
      .not.toContain('late.csv')
  })

  it('answers quickly on a long run of blank lines and spaces', () => {
    const code = `${'\n  '.repeat(9_000)}import${' '.repeat(9_000)}`
    const startedAt = performance.now()

    getCodeStepTitle(code, 'python', 'done')

    expect(performance.now() - startedAt).toBeLessThan(500)
  })
})

describe('findCodeFileName', () => {
  it('returns the base name, never the path', () => {
    expect(findCodeFileName('x = "/mnt/data/sub/dir/report.pdf"'))
      .toBe('report.pdf')
    expect(findCodeFileName('x = "C:\\\\work\\\\report.json"'))
      .toBe('report.json')
  })

  it('skips f-string placeholders and unlisted extensions', () => {
    expect(findCodeFileName('a = f"{name}.xlsx"\nb = "notes.txt"'))
      .toBe('')
  })

  it('shortens a long name and keeps the extension', () => {
    const name = `${'quarterly-results-'.repeat(4)}final.xlsx`
    const shortened = findCodeFileName(`load("${name}")`)

    expect(shortened.length).toBe(CODE_STEP_FILE_NAME_MAX_LENGTH)
    expect(shortened.endsWith('….xlsx')).toBe(true)
  })

  it('reads only the extensions a rule asks for', () => {
    const code = 'plt.savefig("chart.png")\nload("data.csv")'

    expect(findCodeFileName(code, ['.csv'])).toBe('data.csv')
    expect(findCodeFileName(code)).toBe('chart.png')
  })
})
