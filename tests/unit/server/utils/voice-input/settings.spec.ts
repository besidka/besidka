import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildVoiceInputSettingsUpdate,
  readVoiceInputSettings,
} from '~~/server/utils/voice-input/settings'

const findFirst = vi.fn()

const db = {
  query: { userSettings: { findFirst } },
} as unknown as Parameters<typeof readVoiceInputSettings>[0]

describe('readVoiceInputSettings', () => {
  beforeEach(() => {
    findFirst.mockReset()
  })

  it('returns the defaults when the user has no settings row', async () => {
    findFirst.mockResolvedValue(undefined)

    expect(await readVoiceInputSettings(db, 3)).toEqual({
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: [],
      silenceNoticeSeen: false,
    })
    expect(findFirst).toHaveBeenCalledWith({
      where: { userId: 3 },
      columns: { voiceInput: true },
    })
  })

  it('returns the defaults when the column is null', async () => {
    findFirst.mockResolvedValue({ voiceInput: null })

    expect((await readVoiceInputSettings(db, 3)).model).toBeNull()
  })

  it('merges the saved value over the defaults', async () => {
    findFirst.mockResolvedValue({
      voiceInput: { language: 'uk', noticeAckProviders: ['google'] },
    })

    expect(await readVoiceInputSettings(db, 3)).toEqual({
      model: null,
      language: 'uk',
      holdSpace: null,
      noticeAckProviders: ['google'],
      silenceNoticeSeen: false,
    })
  })
})

describe('buildVoiceInputSettingsUpdate', () => {
  beforeEach(() => {
    findFirst.mockReset()
    findFirst.mockResolvedValue({
      voiceInput: {
        model: null,
        language: 'en',
        holdSpace: true,
        noticeAckProviders: ['openai'],
      },
    })
  })

  it('rejects an unknown model id with 400', async () => {
    await expect(buildVoiceInputSettingsUpdate(db, 1, { model: 'nope' }))
      .rejects.toMatchObject({ status: 400, message: 'Unknown voice model' })
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('accepts a catalog model and keeps the other saved values', async () => {
    const result = await buildVoiceInputSettingsUpdate(db, 1, {
      model: 'gpt-transcribe',
    })

    expect(result).toEqual({
      model: 'gpt-transcribe',
      language: 'en',
      holdSpace: true,
      noticeAckProviders: ['openai'],
      silenceNoticeSeen: false,
    })
  })

  it('accepts null to clear the choice without a catalog lookup failure', async () => {
    const result = await buildVoiceInputSettingsUpdate(db, 1, { model: null })

    expect(result.model).toBeNull()
  })

  it('unions acknowledged providers without duplicates', async () => {
    const result = await buildVoiceInputSettingsUpdate(db, 1, {
      noticeAckProviders: ['google', 'openai'],
    })

    expect(result.noticeAckProviders).toEqual(['openai', 'google'])
  })

  it('overrides scalar fields from the patch', async () => {
    const result = await buildVoiceInputSettingsUpdate(db, 1, {
      language: null,
      holdSpace: false,
    })

    expect(result).toMatchObject({ language: null, holdSpace: false })
    expect(result.noticeAckProviders).toEqual(['openai'])
  })
})
