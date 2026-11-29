import { beforeEach, describe, expect, it } from 'vitest'
import {
  useChatContextSections,
} from '../../../app/composables/chat-context-sections'

describe('useChatContextSections', () => {
  beforeEach(() => {
    clearNuxtState('chat-context-open-sections')
  })

  it('starts every section collapsed', () => {
    const { isSectionOpen } = useChatContextSections()

    for (const id of ['outputs', 'inputs', 'used', 'approvals'] as const) {
      expect(isSectionOpen(id)).toBe(false)
    }
  })

  it('opens and closes one section at a time', () => {
    const { isSectionOpen, toggleSection } = useChatContextSections()

    toggleSection('approvals')

    expect(isSectionOpen('approvals')).toBe(true)
    expect(isSectionOpen('used')).toBe(false)

    toggleSection('approvals')

    expect(isSectionOpen('approvals')).toBe(false)
  })

  it('shares the open state between instances in one session', () => {
    useChatContextSections().toggleSection('inputs')

    expect(useChatContextSections().isSectionOpen('inputs')).toBe(true)
  })
})
