import { beforeEach, describe, expect, it } from 'vitest'
import type { FileMetadata } from '#shared/types/files.d'
import type { AttachedArtifact } from '~/types/chat-input-tools'
import {
  joinDraftTexts,
  mergeAttachments,
  useComposerAttachmentsHandOff,
} from '../../../app/composables/composer-draft'

const SKILL = { skillId: 'skill-1', name: 'Weekly report', version: 1 }

function createFile(storageKey: string) {
  return { id: storageKey, storageKey } as FileMetadata
}

function createArtifact(artifactId: string): AttachedArtifact {
  return { artifactId, version: 1, kind: 'html', title: artifactId }
}

describe('a failed message and the one written after it', () => {
  it('joins the texts in the order they were written', () => {
    expect(joinDraftTexts('first', 'second')).toBe('first\n\nsecond')
    expect(joinDraftTexts('first', ' ')).toBe('first')
    expect(joinDraftTexts('', 'second')).toBe('second')
  })

  it('keeps the attachments of both, each one once', () => {
    expect(mergeAttachments(
      { files: [createFile('a')], artifacts: [createArtifact('x')] },
      {
        files: [createFile('a'), createFile('b')],
        artifacts: [createArtifact('x'), createArtifact('y')],
      },
    )).toEqual({
      files: [createFile('a'), createFile('b')],
      artifacts: [createArtifact('x'), createArtifact('y')],
    })
  })
})

describe('useComposerAttachmentsHandOff', () => {
  const attachments = {
    files: [createFile('a')],
    artifacts: [createArtifact('x')],
    skill: { ...SKILL, source: 'menu' as const },
    builtinCommand: null,
  }

  beforeEach(() => {
    clearNuxtState('composer:attachments-hand-off')
  })

  it('gives the attachments to the created chat once', () => {
    const { handOff, take } = useComposerAttachmentsHandOff()

    handOff('chat-a', attachments)

    expect(take('chat-a')).toEqual(attachments)
    expect(take('chat-a')).toBeNull()
  })

  it('gives nothing to another chat', () => {
    const { handOff, take } = useComposerAttachmentsHandOff()

    handOff('chat-a', attachments)

    expect(take('chat-b')).toBeNull()
  })
})
