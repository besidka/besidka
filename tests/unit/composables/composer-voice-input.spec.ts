import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent } from 'vue'
import { useComposerVoiceInput } from '~/composables/composer-voice-input'

enableAutoUnmount(afterEach)

async function mountComposable() {
  let result: ReturnType<typeof useComposerVoiceInput> | null = null

  await mountSuspended(defineComponent({
    setup() {
      result = useComposerVoiceInput()

      return () => null
    },
  }))

  return result as unknown as ReturnType<typeof useComposerVoiceInput>
}

const phrase = {
  model: 'gpt-4o-mini-transcribe',
  provider: 'openai',
  seconds: 2,
  characters: 20,
  cost: 0.001,
}

describe('useComposerVoiceInput', () => {
  afterEach(async () => {
    const composer = await mountComposable()

    composer.clear()
  })

  it('adds phrases per model and takes them once', async () => {
    const composer = await mountComposable()

    composer.add(phrase)
    composer.add({ ...phrase, seconds: 3, characters: 10 })

    const taken = composer.take()

    expect(taken).toEqual([{
      model: 'gpt-4o-mini-transcribe',
      provider: 'openai',
      seconds: 5,
      requests: 2,
      characters: 30,
      cost: 0.002,
    }])
    expect(composer.take()).toBeUndefined()
  })

  it('shares totals across composer instances', async () => {
    const first = await mountComposable()
    const second = await mountComposable()

    first.add(phrase)

    expect(second.usage.value).toHaveLength(1)
  })

  it('restores taken totals with their request count', async () => {
    const composer = await mountComposable()

    composer.add(phrase)
    composer.add(phrase)

    const taken = composer.take()

    composer.add(phrase)
    composer.restore(taken)

    expect(composer.usage.value).toEqual([
      expect.objectContaining({
        seconds: 6,
        requests: 3,
        characters: 60,
      }),
    ])
  })

  it('ignores an empty restore and clears', async () => {
    const composer = await mountComposable()

    composer.restore(undefined)
    composer.restore([])

    expect(composer.usage.value).toEqual([])

    composer.add(phrase)
    composer.clear()

    expect(composer.usage.value).toEqual([])
  })
})
