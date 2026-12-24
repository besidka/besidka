import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  centerOnScreen,
  pickDevice,
  resolveOrigin,
  screenshotName,
} from '../../../scripts/ci/ios-check.mjs'
import { buildInputs, hasNoRunner } from '../../../scripts/ios-check.mjs'

const steps = 'export default async (ios) => {\n  await ios.open(\'/\')\n}\n'

describe('resolveOrigin', () => {
  it.each([
    ['12', 'https://pr-12-besidka.chernenko.workers.dev'],
    ['preview', 'https://preview-besidka.chernenko.workers.dev'],
    ['production', 'https://besidka.com'],
  ])('maps %s to its host', (target, origin) => {
    expect(resolveOrigin(target)).toBe(origin)
  })

  it.each([undefined, '', '0', '12.evil.example', 'https://evil.example'])(
    'refuses %s',
    (target) => {
      expect(() => resolveOrigin(target)).toThrow('pull request number')
    },
  )
})

describe('pickDevice', () => {
  const runtime = 'com.apple.CoreSimulator.SimRuntime'

  it('takes the newest iOS, comparing versions as numbers', () => {
    const devices = {
      [`${runtime}.iOS-26-5`]: [{ name: 'iPhone 17', udid: 'older' }],
      [`${runtime}.iOS-26-10`]: [
        { name: 'iPad Air', udid: 'ipad' },
        { name: 'iPhone 17', udid: 'newest' },
      ],
      [`${runtime}.watchOS-27-0`]: [{ name: 'iPhone 17', udid: 'watch' }],
    }

    expect(pickDevice(devices)).toEqual({ udid: 'newest', version: '26.10' })
  })

  it('says when the runner has no such iPhone', () => {
    expect(() => pickDevice({ [`${runtime}.iOS-26-5`]: [] }))
      .toThrow('No simulator called iPhone 17')
  })
})

describe('centerOnScreen', () => {
  const box = { x: 283, y: 249, width: 83, height: 139 }

  it('returns the center of a control', () => {
    expect(centerOnScreen(box)).toEqual({ x: 325, y: 319 })
  })

  it('adds the position of the sheet that a row belongs to', () => {
    expect(centerOnScreen(box, { x: 9, y: 477 })).toEqual({ x: 334, y: 796 })
  })
})

describe('screenshotName', () => {
  it('keeps the order and drops characters that a path cannot hold', () => {
    expect(screenshotName(3, 'app ../Email field'))
      .toBe('03-app-email-field.png')
  })
})

describe('buildInputs', () => {
  it('passes the target and the steps on', () => {
    expect(buildInputs('preview', steps)).toEqual({ target: 'preview', steps })
  })

  it('refuses a file that the runner could not start or GitHub refuses', () => {
    expect(() => buildInputs('preview', 'await ios.open()'))
      .toThrow('default export')
    expect(() => buildInputs('preview', steps + ' '.repeat(60_000)))
      .toThrow('over 60000 characters')
  })
})

describe('hasNoRunner', () => {
  it('tells a job that never got a runner from one that was stopped', () => {
    const waiting = { conclusion: 'cancelled', runner_id: 0 }

    expect(hasNoRunner({ jobs: [waiting] })).toBe(true)
    expect(hasNoRunner({ jobs: [{ ...waiting, runner_id: 7 }] })).toBe(false)
    expect(hasNoRunner({ jobs: [{ ...waiting, conclusion: 'failure' }] }))
      .toBe(false)
  })
})

describe('ios-check.yml', () => {
  const content = readFileSync('.github/workflows/ios-check.yml', 'utf8')
  const { on, jobs } = parse(content)
  const [job] = Object.values<Record<string, any>>(jobs)

  it('runs the given steps with no secret and a read-only token', () => {
    expect(Object.keys(on)).toEqual(['push', 'workflow_dispatch'])
    expect(Object.keys(jobs)).toHaveLength(1)
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(job['cache-mode']).toBe('none')
    expect(job.steps[0].with['persist-credentials']).toBe(false)
    expect(content).not.toMatch(/secrets\.|github\.token|environment:/)
  })

  it('reads the inputs from the event file, so the log does not show them', () => {
    expect(content).not.toMatch(/\$\{\{\s*(inputs|github\.event)/)
  })
})
