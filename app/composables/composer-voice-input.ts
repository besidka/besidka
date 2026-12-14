import type {
  MessageVoiceInput,
  VoiceInputTranscriptionUsage,
} from '#shared/types/voice-input.d'
import { addVoiceInputUsage } from '#shared/utils/voice-input'

/**
 * What dictating into the message being written has cost so far, one entry
 * per voice model. It rides on the next message sent from the composer
 * (`voiceInput` in the send body), so the cost lives with that message.
 * Memory only: a dictation that is never sent leaves no chat record.
 */
export function useComposerVoiceInput() {
  const usage = useState<MessageVoiceInput[]>(
    'composer:voice-input-usage',
    () => [],
  )

  function add(next: VoiceInputTranscriptionUsage) {
    usage.value = addVoiceInputUsage(usage.value, next)
  }

  /** Returns the totals for a send and clears them. */
  function take(): MessageVoiceInput[] | undefined {
    const taken = usage.value

    usage.value = []

    return taken.length ? taken : undefined
  }

  function restore(previous: MessageVoiceInput[] | undefined) {
    if (!previous?.length) {
      return
    }

    let merged = usage.value

    for (const entry of previous) {
      merged = addVoiceInputUsage(merged, {
        model: entry.model,
        provider: entry.provider,
        seconds: entry.seconds,
        characters: entry.characters,
        cost: entry.cost,
      }, entry.requests)
    }

    usage.value = merged
  }

  function clear() {
    usage.value = []
  }

  return { usage, add, take, restore, clear }
}
