import type { VoiceChatPresentation } from '#shared/utils/voice-chat'

export const VOICE_PRESENTATION_OPTIONS: {
  value: VoiceChatPresentation
  label: string
}[] = [
  { value: 'feminine', label: 'Female' },
  { value: 'masculine', label: 'Male' },
]
