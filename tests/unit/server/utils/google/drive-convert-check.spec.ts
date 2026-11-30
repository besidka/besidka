import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { checkOfficeConvertContent } from '~~/server/utils/google/drive-convert-check'
import {
  docxPackage,
  paragraphXml,
  pptxPackage,
  runParagraphXml,
  shapeXml,
  slideXml,
  worksheetXml,
  xlsxPackage,
} from '../../../../fixtures/documents/extract/builders'

const RELATIONSHIPS_NS = 'http://schemas.openxmlformats.org/package/2006/'
  + 'relationships'
const OFFICE_RELATIONSHIP = 'http://schemas.openxmlformats.org/'
  + 'officeDocument/2006/relationships'

function formulaCell(formula: string): string {
  return `<row r="1"><c r="A1"><f>${formula}</f><v>0</v></c></row>`
}

function sheetWith(rows: string, extraFiles: Record<string, string> = {}) {
  return xlsxPackage(
    [{ name: 'Budget', xml: worksheetXml(rows) }],
    { options: { extraFiles } },
  )
}

function relationships(body: string): string {
  return `<?xml version="1.0"?><Relationships xmlns="${RELATIONSHIPS_NS}">`
    + `${body}</Relationships>`
}

describe('checkOfficeConvertContent', () => {
  it('lets a spreadsheet with ordinary formulas through', () => {
    const bytes = sheetWith(
      formulaCell('SUM(B1:B9)')
      + '<row r="2"><c r="A2"><f>MYIMAGE(A1)</f></c></row>'
      + '<row r="3"><c r="A3" t="inlineStr"><is><t>IMAGE("x")</t></is></c>'
      + '</row>',
    )

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('ok')
  })

  it.each([
    'IMAGE("https://example.com/a.png")',
    '_xlfn.IMPORTXML("https://example.com","//a")',
    'importrange("abc","A1:B2")',
    'A1+IMPORTDATA ("https://example.com/a.csv")',
    'IMPORTHTML("https://example.com","table",1)',
    'IMPORTFEED("https://example.com/feed")',
    '&#73;MAGE(&quot;https://example.com&quot;)',
    'IM<!-- split -->AGE("https://example.com")',
    '<![CDATA[IMAGE("https://example.com")]]>',
  ])('refuses a cell formula that fetches from the network: %s',
    (formula) => {
      expect(checkOfficeConvertContent(sheetWith(formulaCell(formula)), 'xlsx'))
        .toBe('external_content')
    })

  it('refuses a shared formula, a prefixed element and a validation formula',
    () => {
      const shared = '<row r="1"><c r="A1"><x:f xmlns:x="urn:x" t="shared" '
        + 'ref="A1:A2" si="0">IMAGE(B1)</x:f></c></row>'
      const validation = worksheetXml('', '<dataValidations count="1">'
        + '<dataValidation type="list" sqref="A1"><formula1>'
        + 'IMPORTRANGE("abc","A1:A9")</formula1></dataValidation>'
        + '</dataValidations>')

      expect(checkOfficeConvertContent(sheetWith(shared), 'xlsx'))
        .toBe('external_content')
      expect(checkOfficeConvertContent(xlsxPackage([{
        name: 'Budget',
        xml: validation,
      }]), 'xlsx')).toBe('external_content')
    })

  it('refuses a defined name that fetches from the network', () => {
    const workbook = '<?xml version="1.0"?><workbook><sheets>'
      + '<sheet name="Budget" sheetId="1" r:id="rId1"/></sheets>'
      + '<definedNames><definedName name="feed">IMPORTFEED("https://x")'
      + '</definedName></definedNames></workbook>'
    const bytes = sheetWith(formulaCell('SUM(1)'), {
      'xl/workbook.xml': workbook,
    })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('external_content')
  })

  it('finds a formula past the first inflate chunks', () => {
    const filler = Array.from({ length: 4000 }, (_value, index) => {
      return `<row r="${index + 2}"><c r="A${index + 2}"><v>${index}</v></c>`
        + '</row>'
    }).join('')
    const bytes = sheetWith(
      `${filler}<row r="5000"><c r="A5000"><f>IMAGE("x")</f></c></row>`,
    )

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('external_content')
  })

  it('finds a formula whatever chunk boundary its tag falls on', () => {
    const filler = Array.from({ length: 9000 }, (_value, index) => {
      return `<row r="${index + 2}"><c r="A${index + 2}"><v>${index}</v></c>`
        + '</row>'
    }).join('')

    for (let padding = 0; padding < 24; padding += 1) {
      const gap = ' '.repeat(padding)
      const prefixed = padding % 2 === 0
      const formula = prefixed
        ? '<x:f xmlns:x="urn:x">IMAGE("x")</x:f>'
        : '<f>IMAGE("x")</f>'
      const bytes = sheetWith(
        `${filler}${gap}<row r="20000"><c r="A20000">${formula}</c></row>`,
      )

      expect(checkOfficeConvertContent(bytes, 'xlsx'))
        .toBe('external_content')
    }
  })

  it.each([
    ['a table calculated column formula',
      'xl/tables/table1.xml',
      '<table><tableColumns><tableColumn id="1" name="a">'
      + '<calculatedColumnFormula>IMAGE("https://x/a.png")'
      + '</calculatedColumnFormula></tableColumn></tableColumns></table>'],
    ['a table totals row formula',
      'xl/tables/table1.xml',
      '<table><tableColumns><tableColumn id="1" name="a">'
      + '<totalsRowFormula>IMPORTXML("https://x","//a")</totalsRowFormula>'
      + '</tableColumn></tableColumns></table>'],
    ['a conditional format formula value',
      'xl/worksheets/sheet2.xml',
      '<worksheet><conditionalFormatting sqref="A1"><cfRule type="dataBar">'
      + '<dataBar><cfvo type="formula" val="IMAGE(&quot;https://x&quot;)"/>'
      + '<cfvo type="max"/></dataBar></cfRule></conditionalFormatting>'
      + '</worksheet>'],
    ['a web query connection',
      'xl/connections.xml',
      '<connections><connection id="1" name="q" type="4"><webPr '
      + 'url="https://example.com/data"/></connection></connections>'],
    ['a connection with a url attribute',
      'xl/connections.xml',
      '<connections><connection id="1" name="q" url="https://x"/>'
      + '</connections>'],
  ])('refuses %s', (_label, path, xml) => {
    const bytes = sheetWith(formulaCell('SUM(1)'), { [path]: xml })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('external_content')
  })

  it('lets a conditional format with a plain formula value and a '
    + 'database connection through', () => {
    const bytes = sheetWith(formulaCell('SUM(1)'), {
      'xl/worksheets/sheet2.xml': '<worksheet><cfvo type="formula" '
        + 'val="SUM(A1:A3)"/><cfvo type="num" val="IMAGE(1)"/>'
        + '<cfvo type="formula" val="MYIMAGE(1)"/></worksheet>',
      'xl/connections.xml': '<connections><connection id="1" name="q" '
        + 'type="1"><dbPr connection="Provider=x" command="select 1"/>'
        + '</connection></connections>',
    })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('ok')
  })

  it('reads only the unprefixed Type and TargetMode of a relationship', () => {
    const smuggled = relationships(
      `<Relationship Id="rId9" Type="${OFFICE_RELATIONSHIP}/image" `
      + 'Target="https://x/a.png" TargetMode="External" xmlns:a="urn:x" '
      + `a:Type="${OFFICE_RELATIONSHIP}/hyperlink"/>`,
    )
    const prefixedMode = relationships(
      `<Relationship Id="rId9" Type="${OFFICE_RELATIONSHIP}/hyperlink" `
      + 'Target="https://x" xmlns:a="urn:x" a:TargetMode="External"/>',
    )
    const repeated = relationships(
      `<Relationship Id="rId9" Type="${OFFICE_RELATIONSHIP}/image" `
      + `Type="${OFFICE_RELATIONSHIP}/hyperlink" `
      + 'Target="https://x" TargetMode="External"/>',
    )
    const verdictOf = (rels: string) => checkOfficeConvertContent(
      sheetWith(formulaCell('SUM(1)'), {
        'xl/worksheets/_rels/sheet1.xml.rels': rels,
      }),
      'xlsx',
    )

    expect(verdictOf(smuggled)).toBe('unreadable')
    expect(verdictOf(prefixedMode)).toBe('unreadable')
    expect(verdictOf(repeated)).toBe('unreadable')
  })

  it('answers unreadable when the parts it scans inflate to more than 50 MB '
    + 'in all', () => {
    const rows = Array.from({ length: 600_000 }, (_value, index) => {
      return `<row r="${index + 1}"/>`
    }).join('')
    const part = `<worksheet><sheetData>${rows}</sheetData></worksheet>`
    const partsOf = (count: number) => {
      const extraFiles: Record<string, string> = {}

      for (let index = 0; index < count; index += 1) {
        extraFiles[`xl/worksheets/part${index}.xml`] = part
      }

      return sheetWith(formulaCell('SUM(1)'), extraFiles)
    }

    expect(part.length).toBeGreaterThan(8 * 1024 * 1024)
    expect(checkOfficeConvertContent(partsOf(2), 'xlsx')).toBe('ok')
    expect(checkOfficeConvertContent(partsOf(7), 'xlsx')).toBe('unreadable')
  }, 60_000)

  it('refuses a package with external link parts', () => {
    const bytes = sheetWith(formulaCell('SUM(1)'), {
      'xl/externalLinks/externalLink1.xml': '<externalLink/>',
    })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('external_content')
  })

  it('refuses an external relationship that is not a hyperlink, in any '
    + 'attribute order and quote style', () => {
    const imageRel = relationships(
      `<Relationship TargetMode='External' Target="https://x/a.png?b>c" `
      + `Id="rId9" Type='${OFFICE_RELATIONSHIP}/image'/>`,
    )
    const bytes = sheetWith(formulaCell('SUM(1)'), {
      'xl/worksheets/_rels/sheet1.xml.rels': imageRel,
    })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('external_content')
  })

  it('lets an external hyperlink through', () => {
    const hyperlinkRel = relationships(
      `<Relationship Id="rId9" Type="${OFFICE_RELATIONSHIP}/hyperlink" `
      + 'Target="https://example.com" TargetMode="External"/>',
    )
    const bytes = sheetWith(formulaCell('SUM(1)'), {
      'xl/worksheets/_rels/sheet1.xml.rels': hyperlinkRel,
    })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('ok')
  })

  it.each(['image', 'oleObject', 'attachedTemplate', 'frame'])(
    'refuses an external %s relationship in a .docx',
    (type) => {
      const bytes = docxPackage(paragraphXml('Plan'), {
        options: {
          extraFiles: {
            'word/_rels/document.xml.rels': relationships(
              `<Relationship Id="rId1" Type="${OFFICE_RELATIONSHIP}/${type}" `
              + 'Target="https://example.com/x" TargetMode="External"/>',
            ),
          },
        },
      })

      expect(checkOfficeConvertContent(bytes, 'docx'))
        .toBe('external_content')
    },
  )

  it('lets a .docx and a .pptx with hyperlinks and internal parts through',
    () => {
      const docx = docxPackage(paragraphXml('IMAGE("x") is plain text'), {
        options: {
          extraFiles: {
            'word/_rels/document.xml.rels': relationships(
              `<Relationship Id="rId1" Type="${OFFICE_RELATIONSHIP}/hyperlink" `
              + 'Target="https://example.com" TargetMode="External"/>'
              + `<Relationship Id="rId2" Type="${OFFICE_RELATIONSHIP}/image" `
              + 'Target="media/image1.png"/>',
            ),
          },
        },
      })
      const pptx = pptxPackage([{
        xml: slideXml(shapeXml([runParagraphXml('Slide')])),
      }])

      expect(checkOfficeConvertContent(docx, 'docx')).toBe('ok')
      expect(checkOfficeConvertContent(pptx, 'pptx')).toBe('ok')
    })

  it('answers unreadable for bytes it cannot check', () => {
    const oversizedTag = `<row r="1"><c r="A1" s="${'x'.repeat(70_000)}"/>`
      + '</row>'

    expect(checkOfficeConvertContent(strToU8('not a zip'), 'xlsx'))
      .toBe('unreadable')
    expect(checkOfficeConvertContent(sheetWith(oversizedTag), 'xlsx'))
      .toBe('unreadable')
  })

  it('refuses a part with a document type declaration', () => {
    const doctype = xlsxPackage([{
      name: 'Budget',
      xml: '<?xml version="1.0"?><!DOCTYPE worksheet [<!ENTITY i "IMAGE">]>'
        + '<worksheet><sheetData><row r="1"><c r="A1"><f>&i;("x")</f></c>'
        + '</row></sheetData></worksheet>',
    }])

    expect(checkOfficeConvertContent(doctype, 'xlsx')).toBe('unreadable')
  })

  it('refuses a worksheet in another encoding', () => {
    const sheet = `<worksheet><sheetData>${formulaCell('IMAGE("x")')}`
      + '</sheetData></worksheet>'
    const utf16 = (text: string, bom: boolean) => {
      const bytes = new Uint8Array((text.length + (bom ? 1 : 0)) * 2)
      const view = new DataView(bytes.buffer)
      const units = `${bom ? '\uFEFF' : ''}${text}`

      for (let index = 0; index < units.length; index += 1) {
        view.setUint16(index * 2, units.charCodeAt(index), true)
      }

      return bytes
    }
    const withPart = (part: Uint8Array | string) => {
      return xlsxPackage([{ name: 'Budget', xml: worksheetXml('') }], {
        options: { extraFiles: { 'xl/worksheets/sheet1.xml': part } },
      })
    }

    expect(checkOfficeConvertContent(withPart(utf16(sheet, true)), 'xlsx'))
      .toBe('unreadable')
    expect(checkOfficeConvertContent(withPart(utf16(sheet, false)), 'xlsx'))
      .toBe('unreadable')
    expect(checkOfficeConvertContent(withPart(
      `<?xml version="1.0" encoding="UTF-16"?>${sheet}`,
    ), 'xlsx')).toBe('unreadable')
    expect(checkOfficeConvertContent(withPart(
      new Uint8Array([0x3c, 0x66, 0x3e, 0xff, 0xfe, 0x3c, 0x2f, 0x66, 0x3e]),
    ), 'xlsx')).toBe('unreadable')
    expect(checkOfficeConvertContent(withPart(
      '<?xml version="1.0" encoding="utf-8"?><worksheet/>',
    ), 'xlsx')).toBe('ok')
  })

  it('scans a sheet the workbook places outside xl/worksheets', () => {
    const bytes = sheetWith(formulaCell('SUM(1)'), {
      'xl/data/s1.xml': `<worksheet><sheetData>${formulaCell('IMAGE("x")')}`
        + '</sheetData></worksheet>',
    })

    expect(checkOfficeConvertContent(bytes, 'xlsx')).toBe('external_content')
  })

  it('reads a stored (not deflated) part too', () => {
    const stored = (formula: string) => zipSync({
      'xl/worksheets/sheet1.xml': [
        strToU8(`<f>${formula}</f>`),
        { level: 0 },
      ],
    })

    expect(checkOfficeConvertContent(stored('SUM(1)'), 'xlsx')).toBe('ok')
    expect(checkOfficeConvertContent(stored('IMAGE("x")'), 'xlsx'))
      .toBe('external_content')
  })
})
