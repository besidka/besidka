import { OFFICE_MEDIA_TYPES } from '#shared/utils/office-files'
import type { OfficeFormat } from '#shared/utils/office-files'
import {
  docxPackage,
  paragraphXml,
  pptxPackage,
  runParagraphXml,
  shapeXml,
  slideXml,
  worksheetXml,
  xlsxPackage,
} from '../documents/extract/builders'

export function googleOfficeExportBytes(format: OfficeFormat): Uint8Array {
  if (format === 'docx') {
    return docxPackage(paragraphXml('Exported plan'))
  }

  if (format === 'xlsx') {
    return xlsxPackage([{ name: 'Budget', xml: worksheetXml('') }])
  }

  return pptxPackage([{
    xml: slideXml(shapeXml([runParagraphXml('Exported slide')])),
  }])
}

export function googleOfficeExports(): Record<string, Uint8Array> {
  return {
    [OFFICE_MEDIA_TYPES.docx]: googleOfficeExportBytes('docx'),
    [OFFICE_MEDIA_TYPES.xlsx]: googleOfficeExportBytes('xlsx'),
    [OFFICE_MEDIA_TYPES.pptx]: googleOfficeExportBytes('pptx'),
  }
}
