import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildVoiceChatSettingsUpdate,
  readVoiceChatSettings,
} from '~~/server/utils/voice-chat/settings'

const findFirst = vi.fn()

const db = {
  query: { userSettings: { findFirst } },
} as unknown as Parameters<typeof readVoiceChatSettings>[0]

beforeEach(() => {
  findFirst.mockReset()
  findFirst.mockResolvedValue({
    voiceChat: {
      presentation: 'feminine',
      voices: { openai: { feminine: 'willow' } },
      noticeAckProviders: ['openai'],
    },
  })
})

describe('readVoiceChatSettings', () => {
  it('returns the defaults without a row', async () => {
    findFirst.mockResolvedValue(undefined)

    expect(await readVoiceChatSettings(db, 3)).toEqual({
      model: null,
      presentation: 'feminine',
      voices: {},
      noticeAckProviders: [],
    })
  })
})

describe('buildVoiceChatSettingsUpdate', () => {
  it('merges the patch into the saved value', async () => {
    expect(await buildVoiceChatSettingsUpdate(db, 3, {
      presentation: 'masculine',
      voices: { openai: { masculine: 'vesper' } },
    })).toEqual({
      model: null,
      presentation: 'masculine',
      voices: { openai: { feminine: 'willow', masculine: 'vesper' } },
      noticeAckProviders: ['openai'],
    })
  })

  it('saves the choice of dictation and read aloud', async () => {
    expect(await buildVoiceChatSettingsUpdate(db, 3, {
      model: 'dictation-read-aloud',
    })).toMatchObject({ model: 'dictation-read-aloud' })
  })

  it('refuses an unknown model', async () => {
    await expect(buildVoiceChatSettingsUpdate(db, 3, { model: 'gpt-live-1' }))
      .rejects.toMatchObject({ status: 400 })
  })

  it('refuses a voice of the other presentation', async () => {
    await expect(buildVoiceChatSettingsUpdate(db, 3, {
      voices: { openai: { feminine: 'vesper' } },
    })).rejects.toMatchObject({ status: 400 })
  })
})
