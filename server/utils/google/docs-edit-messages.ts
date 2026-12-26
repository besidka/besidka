import type { DocsPlanFailureCode } from '~~/server/utils/google/docs-edit-plan'

/**
 * Besidka's own failure codes of the in-place Google Docs tools and the
 * fixed sentence for each. The sentences are written here, never taken from
 * Google, so they may be stored with the chat (`tool-call-log.ts`).
 */
export type GoogleDocsEditFailureCode
  = | 'not_found'
    | 'not_google_doc'
    | 'not_own_unshared'
    | 'no_edit_access'
    | 'no_suggest_access'
    | 'api_disabled'
    | 'api_disabled_own'
    | 'google_refused'
    | 'not_connected'
    | 'reauthorize'
    | 'too_large'
    | 'changed'
    | 'rate_limited'
    | 'unavailable'
    | 'failed'
    | 'not_found_text'
    | Exclude<DocsPlanFailureCode, 'not_found'>

export const GOOGLE_DOCS_EDIT_FAILURE_MESSAGES: Readonly<
  Record<GoogleDocsEditFailureCode, string>
> = {
  not_found: 'That file id is not a Google Doc the user picked or attached '
    + 'from Google Drive, or Google no longer finds it. Nothing was changed. '
    + 'Pass the file_id from google__drive_list_picked as fileId.',
  not_google_doc: 'Only a Google Doc can be edited in place. For any other '
    + 'file, make a corrected copy and save it with google__drive_save_file.',
  not_own_unshared: 'This Google Doc is shared, on a shared drive or owned '
    + 'by someone else, so this tool does not change it. Nothing was changed. '
    + 'Such a Doc takes only suggestions, with google__docs_suggest_shared. '
    + 'Without that tool, offer a corrected copy saved with '
    + 'google__drive_save_file.',
  no_edit_access: 'Google Drive says the user cannot edit this Google Doc, '
    + 'so nothing was changed. Offer a corrected copy instead.',
  no_suggest_access: 'Google Drive says the user can only view this Google '
    + 'Doc, so nothing was changed. Suggestions need Commenter or Editor '
    + 'access from the owner. Tell the user.',
  api_disabled: 'The Google Docs API is not turned on for Besidka\'s Google '
    + 'project, so Docs cannot be changed in place yet. Nothing was changed. '
    + 'Tell the user this is a setup problem on Besidka\'s side, and offer '
    + 'a corrected copy saved with google__drive_save_file instead.',
  api_disabled_own: 'The Google Docs API is not turned on in the user\'s own '
    + 'Google Cloud project, so nothing was changed. Tell the user to turn it '
    + 'on at '
    + 'https://console.cloud.google.com/apis/library/docs.googleapis.com '
    + 'in the project of their own client, then try again.',
  google_refused: 'Google refused access to this Google Doc, so nothing was '
    + 'changed. Tell the user, and offer a corrected copy saved with '
    + 'google__drive_save_file instead.',
  not_connected: 'Google Drive is not connected. Ask the user to connect it '
    + 'on the API Keys page, Google tab.',
  reauthorize: 'Google access has expired. Ask the user to reconnect Google '
    + 'Drive on the API Keys page, Google tab.',
  too_large: 'This document is too large to edit in place. Offer a '
    + 'corrected copy instead.',
  changed: 'The document kept changing while Besidka was editing it, so '
    + 'nothing was changed. Read it again and try once more.',
  rate_limited: 'Google is limiting requests or a Google quota is used up '
    + 'right now. Nothing was changed. Try again later.',
  unavailable: 'Google did not answer in time or could not be reached '
    + 'before anything was changed. Nothing was changed. Try again in a '
    + 'minute.',
  failed: 'Google Docs could not apply the change. Nothing was changed.',
  not_found_text: 'A quoted text was not found in the document. Quote the '
    + 'text exactly as it is now, inside one paragraph, without Markdown '
    + 'markers such as # or -. Text inside a '
    + 'pending suggestion, a smart chip or an image cannot be matched.',
  ambiguous: 'A quoted text appears more than once. Quote a longer part '
    + 'that appears only once, or set all to true for a replace.',
  too_many_matches: 'A replace with all matches too many places. Narrow the '
    + 'quoted text.',
  overlap: 'Two changes touch the same text. Merge them into one change.',
  unreadable: 'The document could not be read in a form Besidka can edit. '
    + 'Nothing was changed.',
}
