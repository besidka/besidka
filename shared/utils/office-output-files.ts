export const OFFICE_OUTPUT_FILES_ROUTE = '/api/v1/files/output-files'
export const OFFICE_OUTPUT_FILE_TEXT_ROUTE = '/api/v1/files/output-text'
export const OFFICE_OUTPUT_FILES_MAX_KEYS = 20
export const OFFICE_OUTPUT_STORAGE_KEY_MAX_LENGTH = 256
export const OFFICE_OUTPUT_FILE_TEXT_MAX_BYTES = 200 * 1024

/**
 * Whether the card can offer a text preview: `ready` only when the text was
 * extracted and stored (the preview route reads it and never extracts),
 * `none` otherwise.
 */
export type OfficeOutputTextState = 'ready' | 'none'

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

export function toOfficeOutputTextState(
  textStatus: string | null | undefined,
): OfficeOutputTextState {
  return textStatus === 'ready' ? 'ready' : 'none'
}
