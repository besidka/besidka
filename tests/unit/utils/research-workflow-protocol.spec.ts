import { describe, expect, it } from 'vitest'
import {
  RESEARCH_MAX_STEP_SECONDS,
  RESEARCH_MAX_WAIT_SECONDS,
  isAllowedResearchOrigin,
  parseResearchAdvanceResponse,
} from '#shared/utils/research-workflow-protocol'

const PREVIEW_ORIGINS = 'https://*-besidka.chernenko.workers.dev'

describe('isAllowedResearchOrigin', () => {
  it.each([
    ['https://besidka.com', 'https://besidka.com'],
    ['https://pr-12-besidka.chernenko.workers.dev', PREVIEW_ORIGINS],
    ['https://preview-besidka.chernenko.workers.dev', PREVIEW_ORIGINS],
    ['https://b.example', 'https://a.example, https://b.example'],
  ])('allows %s for %s', (origin, allowed) => {
    expect(isAllowedResearchOrigin(origin, allowed)).toBe(true)
  })

  it.each([
    ['https://www.besidka.com', 'https://besidka.com'],
    ['http://besidka.com', 'https://besidka.com'],
    ['https://besidka.com.evil.example', 'https://besidka.com'],
    ['https://-besidka.chernenko.workers.dev', PREVIEW_ORIGINS],
    ['https://evil.example/x-besidka.chernenko.workers.dev', PREVIEW_ORIGINS],
    ['https://a.b-besidka.chernenko.workers.dev', PREVIEW_ORIGINS],
    ['https://besidka.com', PREVIEW_ORIGINS],
    ['https://besidka.com', ''],
  ])('refuses %s for %s', (origin, allowed) => {
    expect(isAllowedResearchOrigin(origin, allowed)).toBe(false)
  })
})

describe('parseResearchAdvanceResponse', () => {
  it('reads a plan after the spaces that keep the request open', () => {
    const steps = [{ name: 'segment-0', timeoutSeconds: 300 }]

    expect(parseResearchAdvanceResponse(
      `   ${JSON.stringify({ state: 'run', steps })}`,
    )).toEqual({ state: 'run', steps })
  })

  it('reads a wait', () => {
    expect(parseResearchAdvanceResponse('{"state":"wait","seconds":10}'))
      .toEqual({ state: 'wait', seconds: 10 })
  })

  it('drops fields that it does not know', () => {
    expect(parseResearchAdvanceResponse(JSON.stringify({
      state: 'finished',
      reason: 'done',
    }))).toEqual({ state: 'finished' })
  })

  it.each([
    ['text', 'not json'],
    ['null', 'null'],
    ['an unknown state', '{"state":"later"}'],
    ['a wait without a time', '{"state":"wait"}'],
    [
      'a wait that is too long',
      `{"state":"wait","seconds":${RESEARCH_MAX_WAIT_SECONDS + 1}}`,
    ],
    ['no steps', '{"state":"run","steps":[]}'],
    ['a step without a timeout', '{"state":"run","steps":[{"name":"plan"}]}'],
    [
      'a step named like the driver step',
      '{"state":"run","steps":[{"name":"advance","timeoutSeconds":1}]}',
    ],
    [
      'the same step twice',
      JSON.stringify({
        state: 'run',
        steps: [
          { name: 'plan', timeoutSeconds: 1 },
          { name: 'plan', timeoutSeconds: 1 },
        ],
      }),
    ],
    [
      'too many steps',
      JSON.stringify({
        state: 'run',
        steps: Array.from({ length: 5 }, (_value, index) => {
          return { name: `segment-${index}`, timeoutSeconds: 1 }
        }),
      }),
    ],
    [
      'a step that runs too long',
      JSON.stringify({
        state: 'run',
        steps: [
          { name: 'plan', timeoutSeconds: RESEARCH_MAX_STEP_SECONDS + 1 },
        ],
      }),
    ],
  ])('refuses %s', (_label, text) => {
    expect(parseResearchAdvanceResponse(text)).toBeNull()
  })
})
