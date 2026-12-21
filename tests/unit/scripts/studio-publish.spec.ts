import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  assertBranch,
  assertChecks,
  STUDIO_BRANCH,
} from '../../../scripts/ci/pr-ops.mjs'
import {
  nextStep,
  planSync,
  pullRequestTitle,
} from '../../../scripts/ci/studio-publish.mjs'

const headSha = 'a'.repeat(40)

function createPull(overrides: Record<string, unknown> = {}) {
  return {
    state: 'open',
    merged_at: null,
    mergeable: true,
    head: { sha: headSha },
    ...overrides,
  }
}

describe('pullRequestTitle', () => {
  it('keeps a conventional subject', () => {
    expect(pullRequestTitle('content: fix a typo\n\nCo-authored-by: x'))
      .toBe('content: fix a typo')
  })

  it.each(['Update index.md', 'content:typo', ''])('replaces "%s"', (message) => {
    expect(pullRequestTitle(message))
      .toBe('content: publish changes from Studio')
  })
})

describe('nextStep', () => {
  it('merges when nothing blocks it', () => {
    expect(nextStep({
      pull: createPull(),
      headSha,
      ciState: 'success',
      blocker: null,
    })).toEqual({ action: 'merge' })
  })

  it.each([
    ['pending', 'wait'],
    [undefined, 'wait'],
    ['success', 'wait'],
    ['failure', 'fail'],
    ['error', 'fail'],
  ])('with CI %s and a blocker, answers %s', (ciState, action) => {
    expect(nextStep({
      pull: createPull(),
      headSha,
      ciState,
      blocker: 'x',
    })).toEqual({ action, reason: 'x' })
  })

  it.each([
    [{ state: 'closed' }, 'stop'],
    [{ head: { sha: 'b'.repeat(40) } }, 'stop'],
    [{ mergeable: false }, 'fail'],
  ])('does not merge %o', (overrides, action) => {
    expect(nextStep({
      pull: createPull(overrides),
      headSha,
      ciState: 'success',
      blocker: null,
    }).action).toBe(action)
  })
})

describe('planSync', () => {
  const merged = createPull({ state: 'closed', merged_at: '2026-12-22' })

  it.each([
    ['creates a missing branch', '', false, [], 'create'],
    ['moves a branch without changes', headSha, true, [], 'move'],
    ['moves a merged branch', headSha, false, [merged], 'move'],
    ['keeps an open change', headSha, false, [createPull()], 'keep'],
    ['keeps a change without a pull request', headSha, false, [], 'keep'],
    [
      'keeps a change made after the merge',
      'b'.repeat(40),
      false,
      [merged],
      'keep',
    ],
    [
      'keeps a closed change that was not merged',
      headSha,
      false,
      [createPull({ state: 'closed' })],
      'keep',
    ],
  ])('%s', (_name, studioSha, isAncestor, pulls, plan) => {
    expect(planSync({ studioSha, isAncestor, pulls })).toBe(plan)
  })
})

describe('configuration', () => {
  const { on, jobs } = parse(
    readFileSync('.github/workflows/studio-publish.yml', 'utf8'),
  )

  it('uses one branch name everywhere', () => {
    const wrangler = readFileSync('wrangler.jsonc', 'utf8')

    expect(() => assertBranch(STUDIO_BRANCH)).not.toThrow()
    expect(on.push.branches).toEqual(['main', STUDIO_BRANCH])
    expect(jobs.publish.if).toBe(`github.ref == 'refs/heads/${STUDIO_BRANCH}'`)
    expect(wrangler).toContain(
      `"NUXT_PUBLIC_STUDIO_REPOSITORY_BRANCH": "${STUDIO_BRANCH}"`,
    )
  })

  it('does not wait for its own job', () => {
    expect(() => assertChecks({
      statuses: [{ context: 'CI', state: 'success' }],
      checkRuns: [
        { id: 1, name: 'PR check', status: 'completed', conclusion: 'success' },
        {
          id: 2,
          name: jobs.publish.name,
          status: 'in_progress',
          conclusion: null,
        },
      ],
    })).not.toThrow()
  })
})
