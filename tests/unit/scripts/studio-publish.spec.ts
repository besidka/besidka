import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  assertBranch,
  assertChecks,
  STUDIO_BRANCH,
} from '../../../scripts/ci/pr-ops.mjs'
import {
  findForeignPaths,
  hasFailedCheck,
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

describe('findForeignPaths', () => {
  it('accepts what Studio writes', () => {
    expect(findForeignPaths([
      { filename: 'content/index.md' },
      { filename: 'public/images/a.png', previous_filename: 'public/b.png' },
    ])).toEqual([])
  })

  it('finds code, also as the old name of a moved file', () => {
    expect(findForeignPaths([
      { filename: 'server/api/v1/a.get.ts' },
      { filename: 'content/a.md', previous_filename: 'docs/a.md' },
      { filename: 'app/content/a.vue' },
      { filename: 'public/a.js' },
      { filename: 'public/a.html' },
    ])).toEqual([
      'server/api/v1/a.get.ts',
      'docs/a.md',
      'app/content/a.vue',
      'public/a.js',
      'public/a.html',
    ])
  })

  it('does not trust a list that GitHub cut', () => {
    const files = Array.from({ length: 300 }, (_file, index) => {
      return { filename: `content/${index}.md` }
    })

    expect(findForeignPaths(files)).toHaveLength(1)
  })
})

describe('hasFailedCheck', () => {
  const passed = { id: 1, name: 'PR check', conclusion: 'success' }
  const failed = { id: 2, name: 'PR check', conclusion: 'failure' }

  it.each([
    ['pending', [passed], false],
    ['success', [passed], false],
    ['failure', [passed], true],
    ['error', [], true],
    ['pending', [passed, failed], true],
    ['pending', [failed, { ...passed, id: 3 }], false],
  ])('with CI %s and %o, answers %s', (state, checkRuns, expected) => {
    expect(hasFailedCheck({
      statuses: [{ context: 'CI', state }],
      checkRuns,
    })).toBe(expected)
  })
})

describe('nextStep', () => {
  const ready = {
    pull: createPull(),
    headSha,
    branchSha: headSha,
    hasFailed: false,
    blocker: null,
  }

  it('merges when nothing blocks it', () => {
    expect(nextStep(ready)).toEqual({ action: 'merge' })
  })

  it.each([[false, 'wait'], [true, 'fail']])(
    'with a blocker and a failed check %s, answers %s',
    (hasFailed, action) => {
      expect(nextStep({ ...ready, hasFailed, blocker: 'x' }))
        .toEqual({ action, reason: 'x' })
    },
  )

  it.each([
    [{ state: 'closed' }, 'stop'],
    [{ head: { sha: 'b'.repeat(40) } }, 'wait'],
    [{ mergeable: false }, 'fail'],
  ])('does not merge %o', (overrides, action) => {
    expect(nextStep({ ...ready, pull: createPull(overrides) }).action)
      .toBe(action)
  })

  it('leaves the merge to a newer Publish', () => {
    expect(nextStep({ ...ready, branchSha: 'b'.repeat(40) }).action)
      .toBe('stop')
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
