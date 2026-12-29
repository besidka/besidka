import { describe, expect, it } from 'vitest'
import { ARTIFACT_WRITES_PER_TURN } from '~~/server/utils/ai/artifact-tools'
import {
  buildImageRequestInstruction,
  IMAGE_REQUEST_NO_CLAIM_TEXT,
} from '~~/server/utils/ai/image-request-instruction'

const baseInput = {
  isImageGenerationOn: false,
  imageGenerationSupport: 'no' as const,
  isRunCodeOn: false,
  canRequestRunCode: false,
  canCreateSvgArtifact: true,
}

describe('buildImageRequestInstruction', () => {
  it('adds nothing when Create image is on', () => {
    expect(buildImageRequestInstruction({
      ...baseInput,
      isImageGenerationOn: true,
      isRunCodeOn: true,
    })).toBeNull()
  })

  it('draws PNG files with Run code when it is on', () => {
    const text = buildImageRequestInstruction({
      ...baseInput,
      isRunCodeOn: true,
    })

    expect(text).toContain('draw them with Run code')
    expect(text).toContain('own PNG file')
    expect(text).toContain('Do not make SVG artifacts for them.')
    expect(text).not.toContain('request_run_code')
    expect(text).toContain(IMAGE_REQUEST_NO_CLAIM_TEXT)
  })

  it('asks for Run code first when it can be requested', () => {
    const text = buildImageRequestInstruction({
      ...baseInput,
      canRequestRunCode: true,
    })

    expect(text).toContain('call request_run_code first')
    expect(text).toContain('Do not make SVG artifacts for them.')
  })

  it('sends photos to Create image and graphics to Run code', () => {
    const text = buildImageRequestInstruction({
      ...baseInput,
      imageGenerationSupport: 'yes',
      canRequestRunCode: true,
    }) ?? ''

    expect(text).toContain('turn on Create image in the + menu')
    expect(text.indexOf('Create image'))
      .toBeLessThan(text.indexOf('request_run_code'))
  })

  it('falls back to SVG artifacts without Run code', () => {
    const text = buildImageRequestInstruction(baseInput)

    expect(text).toContain('one svg artifact per image')
    expect(text).toContain('offer the rest in the next message')
    expect(text).toContain('suggest a model with Create image')
  })

  it('points to Create image when the model has it but it is off', () => {
    const text = buildImageRequestInstruction({
      ...baseInput,
      imageGenerationSupport: 'yes',
    })

    expect(text).toContain('turn on Create image in the + menu')
    expect(text).not.toContain('suggest a model')
  })

  it('uses a fenced block when artifacts cannot hold SVG', () => {
    const text = buildImageRequestInstruction({
      ...baseInput,
      canCreateSvgArtifact: false,
      imageGenerationSupport: 'yes',
    })

    expect(text).toContain('SVG in a fenced code block')
    expect(text).not.toContain('artifact')
  })

  it('adds nothing when no tool can make or offer an image', () => {
    expect(buildImageRequestInstruction({
      ...baseInput,
      canCreateSvgArtifact: false,
    })).toBeNull()
  })

  it('names Create image without promising it on a gateway model', () => {
    const text = buildImageRequestInstruction({
      ...baseInput,
      imageGenerationSupport: 'unknown',
    })

    expect(text).toContain('on models that have it')
    expect(text).not.toContain('suggest a model')
  })

  it('adds nothing on a gateway send without svg artifacts', () => {
    expect(buildImageRequestInstruction({
      ...baseInput,
      imageGenerationSupport: 'unknown',
      canCreateSvgArtifact: false,
    })).toBeNull()
  })

  it.each([
    ['Run code on', { isRunCodeOn: true }],
    ['Run code on request', { canRequestRunCode: true }],
    ['SVG artifacts', {}],
    ['no tool at all', { canCreateSvgArtifact: false }],
  ])('offers no control and no model when it is off, with %s', (_name, on) => {
    const text = buildImageRequestInstruction({
      ...baseInput, ...on, imageGenerationSupport: 'off',
    })

    expect(text).toContain('turned off in this organization')
    expect(text).not.toContain('Create image')
    expect(text).not.toContain('suggest a model')
  })

  it('says that a free model does not make images', () => {
    for (const canCreateSvgArtifact of [true, false]) {
      const text = buildImageRequestInstruction({
        ...baseInput, canCreateSvgArtifact, imageGenerationSupport: 'not-paid',
      })

      expect(text).toContain('does not work with this free model')
      expect(text).not.toContain('Create image')
    }
  })

  it('states the artifact write limit from the code', () => {
    expect(buildImageRequestInstruction(baseInput))
      .toContain(`At most ${ARTIFACT_WRITES_PER_TURN} artifacts`)
  })

  it('keeps an explicit SVG request as SVG', () => {
    expect(buildImageRequestInstruction({
      ...baseInput,
      isRunCodeOn: true,
    })).toContain('did not ask for SVG')
  })
})
