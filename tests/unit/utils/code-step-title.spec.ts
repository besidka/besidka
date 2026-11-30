import { describe, expect, it } from 'vitest'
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
      'Inspected the file structure',
      'Inspecting the file structure',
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
