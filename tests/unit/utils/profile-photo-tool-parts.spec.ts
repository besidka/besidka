import { describe, expect, it } from 'vitest'
import {
  hasProfilePhotoToolResult,
} from '../../../app/utils/profile-photo-tool-parts'

describe('hasProfilePhotoToolResult', () => {
  it('finds a finished set or delete photo tool in the last reply', () => {
    expect(hasProfilePhotoToolResult([
      { role: 'user', parts: [] },
      {
        role: 'assistant',
        parts: [{
          type: 'dynamic-tool',
          toolName: 'besidka__set_profile_photo',
          state: 'output-available',
        }],
      },
    ])).toBe(true)
    expect(hasProfilePhotoToolResult([{
      role: 'assistant',
      parts: [{
        type: 'tool-besidka__delete_profile_photo',
        state: 'output-available',
      }],
    }])).toBe(true)
  })

  it('ignores other tools, pending calls and older messages', () => {
    expect(hasProfilePhotoToolResult([{
      role: 'assistant',
      parts: [{
        type: 'dynamic-tool',
        toolName: 'besidka__set_profile_photo',
        state: 'approval-requested',
      }],
    }])).toBe(false)
    expect(hasProfilePhotoToolResult([{
      role: 'assistant',
      parts: [{ type: 'tool-besidka__list_files', state: 'output-available' }],
    }])).toBe(false)
    expect(hasProfilePhotoToolResult([
      {
        role: 'assistant',
        parts: [{
          type: 'tool-besidka__set_profile_photo',
          state: 'output-available',
        }],
      },
      { role: 'user', parts: [] },
    ])).toBe(false)
    expect(hasProfilePhotoToolResult([])).toBe(false)
  })
})
