import type { GoogleConnectResult } from '#shared/utils/google-connections'
import type { GoogleClientKind } from '#shared/utils/organization-google'

export interface GoogleConnectResultMessage {
  type: 'success' | 'info' | 'error'
  title: string
  description?: string
}

type GoogleConnectResultMessages
  = Record<GoogleConnectResult, GoogleConnectResultMessage>

export const GOOGLE_CONNECT_RESULT_MESSAGES: Readonly<
  Record<GoogleClientKind, GoogleConnectResultMessages>
> = {
  besidka: {
    connected: { type: 'success', title: 'Google Drive connected' },
    partial: {
      type: 'info',
      title: 'Google Drive connected with less access',
      description: 'Only what Google granted is listed here.',
    },
    denied: {
      type: 'info',
      title: 'Google Drive was not connected',
      description: 'You canceled on the Google page.',
    },
    missing_scope: {
      type: 'error',
      title: 'Google Drive was not connected',
      description: 'Allow access to the files you pick, then try again.',
    },
    expired: {
      type: 'error',
      title: 'The connection timed out',
      description: 'Start again from here.',
    },
    error: {
      type: 'error',
      title: 'Google Drive could not be connected',
      description: 'Try again in a moment.',
    },
  },
  byo: {
    connected: { type: 'success', title: 'Google connected with your client' },
    partial: {
      type: 'info',
      title: 'Google granted only part of the access',
      description: 'Only what Google granted is listed here.',
    },
    denied: {
      type: 'info',
      title: 'Google was not connected',
      description: 'You canceled on the Google page.',
    },
    missing_scope: {
      type: 'error',
      title: 'Google was not connected',
      description: 'Google granted none of the access you asked for.',
    },
    expired: {
      type: 'error',
      title: 'The connection timed out',
      description: 'Start again from here.',
    },
    error: {
      type: 'error',
      title: 'Google could not be connected',
      description: 'Check the client id and secret, and that the redirect '
        + 'address shown next to Connect is in your client\'s Authorized '
        + 'redirect URIs, then try again.',
    },
  },
  organization: {
    connected: { type: 'success', title: 'Google connected' },
    partial: {
      type: 'info',
      title: 'Google granted only part of the access',
      description: 'Only what Google granted works here.',
    },
    denied: {
      type: 'info',
      title: 'Google was not connected',
      description: 'You canceled on the Google page, or your organization '
        + 'does not allow this account there.',
    },
    missing_scope: {
      type: 'error',
      title: 'Google was not connected',
      description: 'Google granted none of the access Besidka asked for.',
    },
    expired: {
      type: 'error',
      title: 'The connection timed out',
      description: 'Start again from here.',
    },
    error: {
      type: 'error',
      title: 'Google could not be connected',
      description: 'Try again. If it fails again, ask an owner or admin of '
        + 'the organization to check its Google client.',
    },
  },
}

export function getGoogleConnectResultMessage(
  clientMode: GoogleClientKind,
  result: GoogleConnectResult,
): GoogleConnectResultMessage {
  return GOOGLE_CONNECT_RESULT_MESSAGES[clientMode][result]
}

export function reportGoogleConnectResult(
  clientMode: GoogleClientKind,
  result: GoogleConnectResult,
) {
  const message = getGoogleConnectResultMessage(clientMode, result)

  if (message.type === 'success') {
    useSuccessMessage(message.title, message.description)

    return
  }

  if (message.type === 'info') {
    useInfoMessage(message.title, message.description)

    return
  }

  useErrorMessage(message.title, message.description)
}
