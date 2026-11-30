export const OFFICE_OUTPUT_FILES_ROUTE = '/api/v1/files/output-files'
export const OFFICE_OUTPUT_FILE_TEXT_ROUTE = '/api/v1/files/output-text'
export const OFFICE_OUTPUT_FILES_MAX_KEYS = 20
export const OFFICE_OUTPUT_FILE_TEXT_MAX_BYTES = 200 * 1024

/**
 * Whether the card can offer a text preview: `ready` when the text was
 * extracted, `pending` when it was not extracted yet (the preview extracts it
 * on first open), `none` when extraction found no text or failed.
 */
export type OfficeOutputTextState = 'ready' | 'pending' | 'none'

export interface OfficeOutputFileMeta {
  storageKey: string
  size: number
  textState: OfficeOutputTextState
  driveCopyId: string | null
}

export interface OfficeOutputFilesResponse {
  files: OfficeOutputFileMeta[]
}

export interface OfficeOutputFileTextResponse {
  text: string
  isTruncated: boolean
}

const UNUSABLE_TEXT_STATUSES = new Set<string>(['empty', 'failed', 'too_large'])

export function toOfficeOutputTextState(
  textStatus: string | null | undefined,
): OfficeOutputTextState {
  if (textStatus && UNUSABLE_TEXT_STATUSES.has(textStatus)) {
    return 'none'
  }

  return textStatus === 'ready' ? 'ready' : 'pending'
}
