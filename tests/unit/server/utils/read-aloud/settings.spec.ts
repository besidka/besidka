import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildReadAloudSettingsUpdate,
  readReadAloudSettings,
} from '~~/server/utils/read-aloud/settings'

const findFirst = vi.fn()

const db = {
  query: { userSettings: { findFirst } },
} as unknown as Parameters<typeof readReadAloudSettings>[0]

beforeEach(() => {
  findFirst.mockReset()
  findFirst.mockResolvedValue({
    readAloud: {
      model: 'grok-tts',
      voices: { grok: { feminine: 'eve' } },
      noticeAckRecipients: ['xai'],
    },
  })
})

describe('read aloud settings', () => {
  it('returns the defaults without a row', async () => {
    findFirst.mockResolvedValue(undefined)

    expect(await readReadAloudSettings(db, 3)).toEqual({
      model: null,
      presentation: 'feminine',
      voices: {},
      noticeAckRecipients: [],
    })
  })

  it('merges the patch into the saved value', async () => {
    expect(await buildReadAloudSettingsUpdate(db, 3, {
      model: 'device',
      voices: { openai: { any: 'cedar' } },
    })).toEqual({
      model: 'device',
      presentation: 'feminine',
      voices: { grok: { feminine: 'eve' }, openai: { any: 'cedar' } },
      noticeAckRecipients: ['xai'],
    })
  })

  it.each([
    { model: 'tts-1' },
    { voices: { openai: { any: 'nobody' } } },
    { voices: { grok: { masculine: 'eve' } } },
    { voices: { openai: { feminine: 'cedar' } } },
  ])('refuses %j', async (patch) => {
    await expect(buildReadAloudSettingsUpdate(db, 3, patch))
      .rejects.toMatchObject({ status: 400 })
  })
})
