import type { GoogleEditAccessCode } from '~~/server/utils/google/edit-target'

/**
 * The failures that belong to one change of a Sheets edit, so the refusal
 * names its number.
 */
export const GOOGLE_SHEETS_EDIT_CHANGE_CODES = [
  'tab_not_found',
  'outside_sheet',
  'value_changed',
  'hidden_value',
  'unclear_value',
  'formula_cell',
  'computed_cell',
] as const

/**
 * Besidka's own failure codes of the in-place Google Sheets tool and the
 * fixed sentence for each. The sentences are written here, never taken from
 * Google or from the spreadsheet, so they may be stored with the chat
 * (`tool-call-log.ts`).
 */
export type GoogleSheetsEditFailureCode
  = | Exclude<GoogleEditAccessCode, 'wrong_type'>
    | 'not_google_sheet'
    | 'too_large'
    | 'unreadable'
    | typeof GOOGLE_SHEETS_EDIT_CHANGE_CODES[number]

export const GOOGLE_SHEETS_EDIT_FAILURE_MESSAGES: Readonly<
  Record<GoogleSheetsEditFailureCode, string>
> = {
  not_found: 'That file id is not a Google Sheet the user picked or attached '
    + 'from Google Drive, or Google no longer finds it. Nothing was changed. '
    + 'Pass the file_id from google__drive_list_picked as fileId.',
  not_google_sheet: 'Only a Google Sheet can be edited in place, and this '
    + 'file is not one (an .xlsx file in Drive is not a Google Sheet). '
    + 'Nothing was changed. Make a corrected copy and save it with '
    + 'google__drive_save_file.',
  not_own_unshared: 'Besidka edits only Google Sheets the user owns that are '
    + 'not shared with anyone and not on a shared drive. Nothing was '
    + 'changed. Tell the user, and offer a corrected copy saved with '
    + 'google__drive_save_file instead.',
  no_edit_access: 'Google Drive says the user cannot edit this Google Sheet, '
    + 'so nothing was changed. Offer a corrected copy instead.',
  api_disabled: 'The Google Sheets API is not turned on for Besidka\'s '
    + 'Google project, so Sheets cannot be changed in place yet. Nothing was '
    + 'changed. Tell the user this is a setup problem on Besidka\'s side, '
    + 'and offer a corrected copy saved with google__drive_save_file '
    + 'instead.',
  api_disabled_own: 'The Google Sheets API is not turned on in the user\'s '
    + 'own Google Cloud project, so nothing was changed. Tell the user to '
    + 'turn it on at '
    + 'https://console.cloud.google.com/apis/library/sheets.googleapis.com '
    + 'in the project of their own client, then try again.',
  google_refused: 'Google refused access to this Google Sheet, so nothing '
    + 'was changed. A protected range can be the reason. Tell the user, and '
    + 'offer a corrected copy saved with google__drive_save_file instead.',
  not_connected: 'Google Drive is not connected. Ask the user to connect it '
    + 'on the API Keys page, Google tab.',
  reauthorize: 'Google access has expired. Ask the user to reconnect Google '
    + 'Drive on the API Keys page, Google tab.',
  rate_limited: 'Google is limiting requests or a Google quota is used up '
    + 'right now. Nothing was changed. Try again later.',
  unavailable: 'Google did not answer in time or could not be reached '
    + 'before anything was changed. Nothing was changed. Try again in a '
    + 'minute.',
  failed: 'Google Sheets could not apply the change. Nothing was changed.',
  too_large: 'The cells to check are too large to read in one call. Nothing '
    + 'was changed. Send fewer changes at once.',
  unreadable: 'The spreadsheet could not be read in a form Besidka can edit. '
    + 'Nothing was changed.',
  tab_not_found: 'There is no tab with that name that holds cells. Nothing '
    + 'was changed. Use the tab name exactly as it is in the spreadsheet.',
  outside_sheet: 'That cell or range is outside the tab. Nothing was '
    + 'changed. This tool does not add rows or columns: ask the user to add '
    + 'them first.',
  value_changed: 'The cell does not hold the value sent as before. Nothing '
    + 'was changed. Read the file again with google__drive_read_file and '
    + 'send the current value.',
  hidden_value: 'The cell is not empty: it holds a value that does not '
    + 'show, because of its number format or because it is only invisible '
    + 'characters. Nothing was changed. Tell the user, and change it only '
    + 'when they say what the cell holds.',
  unclear_value: 'It is not clear which number, date or time the new value '
    + 'is, and as text it would be left out of every sum. Nothing was '
    + 'changed. Send a number as 5.5 (a dot, no currency or spaces), a '
    + 'whole number without separators (1300, not 1.300), three decimals '
    + 'with a zero added (1.2340), a '
    + 'percentage as 50%, a date as 2026-12-23, a time as 10:30 or a '
    + 'duration as 30:15:00, in a cell with that number format, or set the '
    + 'format in the same call with set_format. If it must stay text, set '
    + 'the format @ in the same call.',
  formula_cell: 'The cell holds a formula, and before did not quote it. '
    + 'Nothing was changed. Send the whole formula as before, starting with '
    + '=, so the user sees that it is replaced.',
  computed_cell: 'The cell is filled by an array formula, a pivot table or '
    + 'connected data elsewhere in the sheet. Nothing was changed. Change '
    + 'the source instead.',
}
