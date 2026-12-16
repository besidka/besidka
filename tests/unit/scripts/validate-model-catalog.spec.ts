import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const repositoryRoot = resolve(__dirname, '../../..')
const scriptPath = join(repositoryRoot, 'scripts/validate-model-catalog.sh')
const workflowPath = join(
  repositoryRoot,
  '.github/workflows/models-drift-check.yml',
)

const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function runWithFakePnpm(failingCommand?: string) {
  const directory = mkdtempSync(join(tmpdir(), 'validate-catalog-'))

  temporaryDirectories.push(directory)

  const fakePnpm = join(directory, 'pnpm')
  const logFile = join(directory, 'validate.log')

  writeFileSync(fakePnpm, [
    '#!/usr/bin/env bash',
    'echo "fake pnpm $*" >> "$FAKE_PNPM_CALLS"',
    'echo "output of $*"',
    'case "$*" in',
    '  "$FAKE_PNPM_FAIL"*) echo "boom in $*" >&2; exit 3 ;;',
    'esac',
    '',
  ].join('\n'))
  chmodSync(fakePnpm, 0o755)

  const callsFile = join(directory, 'calls.log')
  const result = spawnSync('bash', [scriptPath, logFile], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${directory}:${process.env.PATH}`,
      FAKE_PNPM_CALLS: callsFile,
      FAKE_PNPM_FAIL: failingCommand ?? '__never__',
    },
  })

  return {
    status: result.status,
    stdout: result.stdout,
    log: readFileSync(logFile, 'utf8'),
    calls: readFileSync(callsFile, 'utf8').trim().split('\n'),
  }
}

describe('scripts/validate-model-catalog.sh', () => {
  it('prints only 0 on stdout when every check passes', () => {
    const result = runWithFakePnpm()

    expect(result.status).toBe(0)
    expect(result.stdout).toBe('0\n')
    expect(result.calls).toHaveLength(3)
    expect(result.calls[0]).toBe('fake pnpm run lint')
    expect(result.calls[1]).toBe('fake pnpm run typecheck')
    expect(result.calls[2]).toMatch(/^fake pnpm exec vitest run /)
  })

  it('stops at the first failing check and prints its exit code', () => {
    const result = runWithFakePnpm('run typecheck')

    expect(result.status).toBe(0)
    expect(result.stdout).toBe('3\n')
    expect(result.calls).toEqual([
      'fake pnpm run lint',
      'fake pnpm run typecheck',
    ])
    expect(result.log).toContain('boom in run typecheck')
  })

  it('reports a failing test run in the log', () => {
    const result = runWithFakePnpm('exec vitest')

    expect(result.stdout).toBe('3\n')
    expect(result.log).toContain('$ pnpm exec vitest run')
    expect(result.log).toContain('boom in exec vitest')
  })

  it('only names test paths that exist', () => {
    const script = readFileSync(scriptPath, 'utf8')
    const paths = script.match(/tests\/unit\/[^\s\\]+/g) ?? []

    expect(paths.length).toBeGreaterThan(0)

    for (const path of paths) {
      expect(existsSync(join(repositoryRoot, path)), path).toBe(true)
    }
  })

  it('is used by the drift check for the snapshot, the proposal and the '
    + 'new-model drafts', () => {
    const workflow = readFileSync(workflowPath, 'utf8')
    const uses = workflow.match(/scripts\/validate-model-catalog\.sh/g) ?? []

    expect(uses.length).toBeGreaterThanOrEqual(3)
    expect(workflow).toContain('draft: ${{ steps.drafts-decision.outputs')
  })
})
