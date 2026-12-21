import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  altText,
  assertBranch,
  assertChecks,
  assertMergeable,
  assertOwnerRules,
  assertTitle,
  parseDiff,
} from '../../../scripts/ci/pr-ops.mjs'
import { buildInputs, mediaKey } from '../../../scripts/pr.mjs'

const headSha = 'a'.repeat(40)
const repository = 'owner/repo'

function createDiff(path: string, ...lines: string[]) {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1 +1 @@',
    ...lines,
  ].join('\n')
}

function createPull(overrides: Record<string, unknown> = {}) {
  return {
    number: 7,
    state: 'open',
    draft: false,
    base: { ref: 'main' },
    head: { sha: headSha, repo: { full_name: repository } },
    ...overrides,
  }
}

function createChecks() {
  return {
    statuses: [{ context: 'CI', state: 'success' }],
    checkRuns: [
      { id: 1, name: 'PR check', status: 'completed', conclusion: 'success' },
      { id: 2, name: 'Build', status: 'completed', conclusion: 'success' },
      { id: 3, name: 'Reuse', status: 'completed', conclusion: 'skipped' },
    ],
  }
}

describe('names', () => {
  it('accepts conventional titles and project branches', () => {
    expect(() => assertTitle('feat(chat): add X')).not.toThrow()
    expect(() => assertBranch('ci/BES-645-pr-automation')).not.toThrow()
  })

  it.each(['Add X', 'feature: add X', ''])('rejects the title "%s"', (title) => {
    expect(() => assertTitle(title)).toThrow('conventional commit')
  })

  it.each(['claude/thread-1', 'fix/no-key', 'main'])(
    'rejects the branch "%s"',
    (branch) => {
      expect(() => assertBranch(branch)).toThrow('does not match')
    },
  )

  it('makes alt text from the file name', () => {
    expect(altText('pr-media/7/02-model-picker_dark.png'))
      .toBe('model picker dark')
  })
})

describe('parseDiff', () => {
  it('keeps changed lines that look like file headers', () => {
    const files = parseDiff(createDiff('a.sql', '--- DROP', '+++ x', ' same'))

    expect(files.get('a.sql')).toEqual(['--- DROP', '+++ x'])
  })
})

describe('assertOwnerRules', () => {
  const migration = '.drizzle/migrations/1_x/migration.sql'

  it.each([
    ['shared/utils/legal-notices.ts', '+// comment'],
    [
      'server/utils/legal/consent.ts',
      '+export const CURRENT_CONSENT_VERSION = \'2027\'',
    ],
    ['wrangler.jsonc', '+"NUXT_LEGAL_NOTICE_SWEEP_ENABLED": "true"'],
    ['wrangler.jsonc', '-"NUXT_FEATURES_ROLLOUT_ENABLED": "false"'],
    [migration, '+INSERT INTO legal_notice_approvals VALUES (1);'],
  ])('leaves %s to the owner', (path, line) => {
    expect(() => assertOwnerRules(parseDiff(createDiff(path, line)), true))
      .toThrow('Only the owner merges a legal')
  })

  it('accepts documentation and tests about the same names', () => {
    const files = parseDiff([
      createDiff('docs/legal.md', '+CURRENT_CONSENT_VERSION = x'),
      createDiff('tests/unit/a.spec.ts', '+legal_notice_approvals'),
    ].join('\n'))

    expect(() => assertOwnerRules(files, false)).not.toThrow()
  })

  it.each(['+DROP TABLE `users`;', '+CREATE TABLE `__new_users` (id);'])(
    'never merges a table rebuild: %s',
    (line) => {
      const files = parseDiff(createDiff(migration, line))

      expect(() => assertOwnerRules(files, true)).toThrow('drops or rebuilds')
    },
  )

  it('needs the approval of the owner for an additive migration', () => {
    const files = parseDiff(
      createDiff(migration, '+ALTER TABLE `files` ADD `kind` text;'),
    )

    expect(() => assertOwnerRules(files, false)).toThrow('approval first')
    expect(() => assertOwnerRules(files, true)).not.toThrow()
  })
})

describe('assertMergeable', () => {
  it('accepts the reviewed head', () => {
    expect(() => assertMergeable(createPull(), { repository, headSha }))
      .not.toThrow()
  })

  it.each([
    [{ state: 'closed' }, 'it is closed'],
    [{ draft: true }, 'draft'],
    [{ base: { ref: 'feat/parent' } }, 'not main'],
    [{ head: { sha: headSha, repo: null } }, 'another repository'],
    [
      { head: { sha: 'b'.repeat(40), repo: { full_name: repository } } },
      'not the reviewed',
    ],
  ])('refuses %o', (overrides, message) => {
    expect(() => assertMergeable(
      createPull(overrides),
      { repository, headSha },
    )).toThrow(message)
  })

  it('refuses a short commit', () => {
    expect(() => assertMergeable(
      createPull(),
      { repository, headSha: 'aaaaaaa' },
    )).toThrow('full reviewed commit')
  })
})

describe('assertChecks', () => {
  it('accepts green and skipped checks', () => {
    expect(() => assertChecks(createChecks())).not.toThrow()
  })

  it('uses the newest run of a check', () => {
    const checks = createChecks()

    checks.checkRuns.push({
      id: 0,
      name: 'Build',
      status: 'completed',
      conclusion: 'failure',
    })

    expect(() => assertChecks(checks)).not.toThrow()
  })

  it('refuses a missing CI status or PR check', () => {
    expect(() => assertChecks({ statuses: [], checkRuns: [] }))
      .toThrow('CI is missing; "PR check" has not passed')
  })

  it.each([
    [{ status: 'in_progress', conclusion: null }, 'still running'],
    [{ status: 'completed', conclusion: 'failure' }, 'ended with failure'],
    [{ status: 'completed', conclusion: 'cancelled' }, 'ended with cancelled'],
  ])('refuses a check that is %o', (result, message) => {
    const checks = createChecks()

    checks.checkRuns.push({ id: 9, name: 'Build', ...result } as never)

    expect(() => assertChecks(checks)).toThrow(message)
  })

  it('refuses another status that is not green', () => {
    const checks = createChecks()

    checks.statuses.push({ context: 'Preview Deploy', state: 'pending' })

    expect(() => assertChecks(checks)).toThrow('"Preview Deploy" is pending')
  })
})

describe('client', () => {
  it('sends only the inputs that the workflow declares', () => {
    const workflow = parse(
      readFileSync('.github/workflows/pr-ops.yml', 'utf8'),
    )
    const declared = Object.keys(workflow.on.workflow_dispatch.inputs)
    const inputs = [
      buildInputs(
        'open',
        { 'title': 'fix: x', 'body-file': 'LICENSE' },
        [],
        'fix/BES-1-x',
      ),
      buildInputs(
        'merge',
        { 'sha': headSha, 'owner-approved-data-change': true },
        ['7'],
        'main',
      ),
    ]

    expect(inputs[0]).toMatchObject({ branch: 'fix/BES-1-x', base: 'main' })
    expect(inputs[1]).toEqual({
      'operation': 'merge',
      'number': '7',
      'head-sha': headSha,
      'owner-approved-data-change': 'true',
    })
    expect(declared).toEqual(
      expect.arrayContaining(inputs.flatMap(Object.keys)),
    )
  })

  it('refuses incomplete commands', () => {
    expect(() => buildInputs('open', {}, [], 'fix/BES-1-x')).toThrow('--title')
    expect(() => buildInputs('edit', {}, ['x'], '')).toThrow('number')
    expect(() => buildInputs('merge', { sha: 'abc' }, ['7'], ''))
      .toThrow('--sha')
  })

  it('keeps the file order and makes safe keys', () => {
    expect(mediaKey('7', 0, '/tmp/02-Model picker#1.PNG'))
      .toBe('pr-media/7/01-model-picker-1.png')
  })
})

describe('pr-ops.yml', () => {
  it('runs only from main, in the environment that holds the token', () => {
    const { jobs } = parse(readFileSync('.github/workflows/pr-ops.yml', 'utf8'))

    expect(jobs.run.if).toBe('github.ref == \'refs/heads/main\'')
    expect(jobs.run.environment).toBe('pr-ops')
  })
})
