import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'
import { getVoiceSampleUrl } from '../../../../app/utils/voice-chat/samples'

describe('getVoiceSampleUrl', () => {
  it('takes the language of the user, else English', () => {
    expect(getVoiceSampleUrl('gpt-live-1.2', 'gleam', 'uk-UA'))
      .toBe('/voice-chat/samples/gpt-live-1.2/gleam-uk.mp3')
    expect(getVoiceSampleUrl('gpt-live-1.2', 'gleam', 'de'))
      .toBe('/voice-chat/samples/gpt-live-1.2/gleam-en.mp3')
  })

  it('has a recorded file for each voice that a user can pick', () => {
    const missing = VOICE_CHAT_MODELS.flatMap((model) => {
      return model.voices.flatMap((voice) => {
        return ['en', 'uk'].map((language) => {
          return getVoiceSampleUrl(model.samplesFolder, voice.id, language)
        })
      })
    }).filter(url => !existsSync(join(process.cwd(), 'public', url)))

    expect(missing).toEqual([])
  })
})
