import type { BuiltinCommandName } from '#shared/utils/builtin-commands'
import type { FileMetadata } from '#shared/types/files.d'
import type { AttachedArtifact } from '~/types/chat-input-tools'
import type { ComposerSkillInvocation } from './composer-skill-invocation'

export interface ComposerAttachments {
  files: FileMetadata[]
  artifacts: AttachedArtifact[]
}

export interface HandedOffAttachments extends ComposerAttachments {
  skill: ComposerSkillInvocation | null
  builtinCommand: BuiltinCommandName | null
}

/**
 * The text of a message that failed to send, followed by what was typed in
 * the composer while it was being sent.
 */
export function joinDraftTexts(failed: string, current: string): string {
  return [failed, current].filter(text => text.trim()).join('\n\n')
}

/**
 * The attachments of a message that failed to send, followed by the ones
 * added while it was being sent.
 */
export function mergeAttachments(
  failed: ComposerAttachments,
  current: ComposerAttachments,
): ComposerAttachments {
  const fileKeys = new Set(failed.files.map(file => file.storageKey))
  const artifactIds = new Set(failed.artifacts.map((artifact) => {
    return artifact.artifactId
  }))

  return {
    files: [
      ...failed.files,
      ...current.files.filter(file => !fileKeys.has(file.storageKey)),
    ],
    artifacts: [
      ...failed.artifacts,
      ...current.artifacts.filter((artifact) => {
        return !artifactIds.has(artifact.artifactId)
      }),
    ],
  }
}

/**
 * Takes what the user attached on the new-chat page while the chat was being
 * created to the composer of that chat. The typed text needs no help: both
 * pages read it from the same preference. The skill and the built-in command
 * do, also when they come from a typed `/name`: the old composer clears that
 * shared state when it goes away, after the new one has read the text.
 */
export function useComposerAttachmentsHandOff() {
  const handedOff = useState<{
    chatSlug: string
    attachments: HandedOffAttachments
  } | null>(
    'composer:attachments-hand-off',
    () => null,
  )

  function handOff(chatSlug: string, attachments: HandedOffAttachments) {
    handedOff.value = { chatSlug, attachments }
  }

  function take(chatSlug: string): HandedOffAttachments | null {
    const taken = handedOff.value

    handedOff.value = null

    return taken?.chatSlug === chatSlug ? taken.attachments : null
  }

  function clear() {
    handedOff.value = null
  }

  return { handOff, take, clear }
}
