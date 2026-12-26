import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import {
  altText,
  assertBranch,
  assertChecks,
  assertDeletable,
  assertMergeable,
  assertOwnerRules,
  assertTitle,
  countAttachments,
  isDestructiveSql,
  parseDiff,
} from '../../../scripts/ci/pr-ops.mjs'
import { buildInputs, dispatchRequest, mediaKey } from '../../../scripts/pr.mjs'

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

  it('refuses a path that git quotes', () => {
    const diff = 'diff --git "a/\\321\\204.sql" "b/\\321\\204.sql"'

    expect(() => parseDiff(diff)).toThrow('Cannot read the path')
  })

  it('reads a path with letters of any alphabet', () => {
    const path = '.drizzle/migrations/1_файли/migration.sql'

    expect([...parseDiff(createDiff(path, '+x')).keys()]).toEqual([path])
  })
})

describe('isDestructiveSql', () => {
  it.each([
    'DROP TABLE `users`;',
    'drop\n  table users;',
    'DROP /* old */ TABLE users;',
    'DROP -- /* old\nTABLE users; -- */',
    'CREATE TABLE `__new_users` (id);',
  ])('finds %j', (sql) => {
    expect(isDestructiveSql(sql)).toBe(true)
  })

  it('accepts an additive migration', () => {
    expect(isDestructiveSql(
      'ALTER TABLE `files` ADD `kind` text;\nDROP INDEX `files_kind`;',
    )).toBe(false)
  })
})

describe('assertOwnerRules', () => {
  const migration = '.drizzle/migrations/1_x/migration.sql'

  function check(diff: string, { isApproved = false, sql = '' } = {}) {
    return assertOwnerRules(parseDiff(diff), {
      isApproved,
      readFile: () => sql,
    })
  }

  it.each([
    ['shared/utils/legal-notices.ts', '+legal_notice_approvals'],
    [
      'server/utils/legal/consent.ts',
      '+CURRENT_CONSENT_VERSION = BASELINE_APPROVED_CONSENT_VERSION',
    ],
    ['wrangler.jsonc', '+"NUXT_LEGAL_NOTICE_SWEEP_ENABLED": "true"'],
    ['wrangler.jsonc', '-"NUXT_FEATURES_ROLLOUT_ENABLED": "false"'],
    ['nuxt.config.ts', '+    featuresRolloutEnabled: \'true\','],
    ['nuxt.config.ts', '+    legalNoticeSweepEnabled: \'true\','],
    ['server/a.ts', '+db.insert(schema.legalNoticeApprovals)'],
    ['server/a.ts', '+db.insert(schema.legalConsentVersionApprovals)'],
    ['server/a.ts', '+const BASELINE_APPROVED_CONSENT_VERSION = \'x\''],
    ['scripts/seed.mjs', '+INSERT INTO legal_notice_approvals'],
    [migration, '+INSERT INTO legal_notice_approvals VALUES (1);'],
  ])('leaves %s to the owner', (path, line) => {
    expect(() => check(createDiff(path, line), { isApproved: true }))
      .toThrow('Only the owner merges a change of the legal approvals')
  })

  it('accepts documentation and tests about the same names', () => {
    const diff = [
      createDiff('docs/legal.md', '+CURRENT_CONSENT_VERSION = x'),
      createDiff('tests/unit/a.spec.ts', '+legal_notice_approvals'),
    ].join('\n')

    expect(check(diff)).toEqual([])
  })

  it('merges an approved migration together with its snapshot', () => {
    const snapshot = '.drizzle/migrations/1_x/snapshot.json'
    const diff = [
      createDiff(migration, '+ALTER TABLE `files` ADD `kind` text;'),
      createDiff(snapshot, '+"name": "legal_notice_approvals",'),
    ].join('\n')

    expect(check(diff, { isApproved: true })).toEqual([migration])
  })

  it('reads the whole migration, not only its changed lines', () => {
    expect(() => check(createDiff(migration, '+TABLE users;'), {
      isApproved: true,
      sql: 'DROP\nTABLE users;',
    })).toThrow('drops or rebuilds')
  })

  it('refuses an approved notice next to a switch or a dropped table', () => {
    const notice = createDiff('shared/utils/legal-notices.ts', '+x')
    const emails = createDiff('wrangler.jsonc', '+legalNoticeSweepEnabled')
    const drop = createDiff(migration, '+DROP TABLE users;')

    expect(() => check(`${notice}\n${emails}`, { isApproved: true }))
      .toThrow('Only the owner merges')
    expect(() => check(`${notice}\n${drop}`, {
      isApproved: true,
      sql: 'DROP TABLE users;',
    })).toThrow('drops or rebuilds')
  })

  it.each([
    [migration, '+ALTER TABLE `files` ADD `kind` text;'],
    ['shared/utils/legal-notices.ts', '+    summary: [\'New sentence\'],'],
    [
      'server/utils/legal/consent.ts',
      '+export const CURRENT_CONSENT_VERSION = \'2027\'',
    ],
    ['content/legal/privacy-policy.md', '+New sentence'],
    ['wrangler.jsonc', '+"migrations_dir": "elsewhere"'],
  ])('needs the approval of the owner for %s', (path, line) => {
    const diff = createDiff(path, line)

    expect(() => check(diff)).toThrow('approval first')
    expect(check(diff, { isApproved: true })).toEqual([path])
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

describe('assertDeletable', () => {
  const branch = 'fix/BES-1-dropped'
  const state = { headSha, currentSha: headSha, pulls: [] }

  it('accepts a leftover project branch at the given commit', () => {
    expect(() => assertDeletable(branch, state)).not.toThrow()
  })

  it.each([
    'main', 'content/studio', 'data/linear-docs-map',
    'chore/models-metadata-drift', 'fix/BES-1-x/../../main', '',
  ])('refuses the branch "%s"', (name) => {
    expect(() => assertDeletable(name, state)).toThrow('can be deleted')
  })

  it('refuses a branch that moved, a short commit and an open pull', () => {
    expect(() => assertDeletable(branch, {
      ...state,
      currentSha: 'b'.repeat(40),
    })).toThrow(`not ${headSha}`)
    expect(() => assertDeletable(branch, {
      ...state,
      headSha: 'aaaaaaa',
      currentSha: 'aaaaaaa',
    })).toThrow('full head commit')
    expect(() => assertDeletable(branch, {
      ...state,
      pulls: [{ number: 7 }],
    })).toThrow('#7')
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

describe('countAttachments', () => {
  it('counts the uploaded files in a body', () => {
    const image = '![a](https://github.com/user-attachments/assets/1)'

    expect(countAttachments(`${image}\n\n${image}`)).toBe(2)
    expect(countAttachments(null)).toBe(0)
  })
})

describe('client', () => {
  it('asks GitHub to return the started run', () => {
    const { args, body } = dispatchRequest({ operation: 'edit' })

    expect(args).toContain('X-GitHub-Api-Version: 2022-11-28')
    expect(body).toEqual({
      ref: 'main',
      inputs: { operation: 'edit' },
      return_run_details: true,
    })
  })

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
        { 'sha': headSha, 'owner-approved': true },
        ['7'],
        'main',
      ),
    ]

    expect(inputs[0]).toMatchObject({ branch: 'fix/BES-1-x', base: 'main' })
    expect(inputs[1]).toEqual({
      'operation': 'merge',
      'number': '7',
      'head-sha': headSha,
      'owner-approved': 'true',
    })
    expect(declared).toEqual(
      expect.arrayContaining(inputs.flatMap(Object.keys)),
    )
  })

  it('refuses incomplete commands', () => {
    expect(() => buildInputs('open', {}, [], 'fix/BES-1-x')).toThrow('--title')
    expect(() => buildInputs('edit', {}, ['x'], '')).toThrow('number')
    expect(() => buildInputs('delete-branch', { sha: headSha }, [], 'fix/x'))
      .toThrow('needs a branch')
    expect(() => buildInputs('delete-branch', {}, ['fix/BES-1-x'], ''))
      .toThrow('needs a branch')
    expect(() => buildInputs('merge', { sha: 'abc' }, ['7'], ''))
      .toThrow('--sha')
  })

  it('keeps the file order and makes safe keys', () => {
    expect(mediaKey('7', 'b1', 0, '/tmp/02-Model picker#1.PNG'))
      .toBe('pr-media/7/b1/01-model-picker-1.png')
  })
})

describe('delete-branch', () => {
  it('sends the named branch, never the current one', () => {
    expect(buildInputs(
      'delete-branch',
      { sha: headSha },
      ['fix/BES-1-dropped'],
      'fix/BES-2-current',
    )).toEqual({
      'operation': 'delete-branch',
      'branch': 'fix/BES-1-dropped',
      'head-sha': headSha,
    })
  })
})

describe('pr-ops.yml', () => {
  it('runs only from main, in the environment that holds the token', () => {
    const { jobs } = parse(readFileSync('.github/workflows/pr-ops.yml', 'utf8'))

    expect(jobs.run.if).toBe('github.ref == \'refs/heads/main\'')
    expect(jobs.run.environment).toBe('pr-ops')
  })
})

describe('pr-check.yml', () => {
  it('runs the checkers of main, not of the pull request', () => {
    const { jobs } = parse(
      readFileSync('.github/workflows/pr-check.yml', 'utf8'),
    )

    for (const job of Object.values<any>(jobs)) {
      expect(job.steps[0].with.ref)
        .toBe('${{ github.event.repository.default_branch }}')
    }
  })
})
