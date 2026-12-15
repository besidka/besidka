import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_PRIORITY,
  REMINDER_DELAY_MS,
  buildDescription,
  findDoneState,
  findTodoState,
  fingerprintReport,
  parsePriority,
  planAlert,
  readFingerprint,
  sendLinearAlert,
} from '../../../scripts/linear-alert.mjs'

const now = new Date('2026-12-15T06:40:00.000Z')
const reminderAt = new Date(now.getTime() + REMINDER_DELAY_MS).toISOString()

const states = [
  { id: 'state-backlog', name: 'Backlog', type: 'backlog', position: 0 },
  { id: 'state-triage', name: 'Ready', type: 'unstarted', position: 1 },
  { id: 'state-todo', name: 'Todo', type: 'unstarted', position: 2 },
  { id: 'state-shipped', name: 'Shipped', type: 'completed', position: 3 },
  { id: 'state-done', name: 'Done', type: 'completed', position: 4 },
  { id: 'state-canceled', name: 'Canceled', type: 'canceled', position: 5 },
]

function createRequest(
  existing: Record<string, unknown> | Record<string, unknown>[] | null,
  { failReminder = false } = {},
) {
  const nodes = existing === null
    ? []
    : Array.isArray(existing) ? existing : [existing]

  return vi.fn(async (
    query: string,
    _variables?: unknown,
    _options?: { retry?: boolean },
  ) => {
    if (query.includes('viewer')) {
      return {
        viewer: { id: 'user-owner' },
        teams: { nodes: [{ id: 'team-bes', states: { nodes: states } }] },
        issues: { nodes },
      }
    }

    if (query.includes('issueCreate')) {
      return {
        issueCreate: {
          success: true,
          issue: {
            id: 'issue-new',
            identifier: 'BES-1',
            url: 'https://linear.test/BES-1',
          },
        },
      }
    }

    if (query.includes('issueReminder') && failReminder) {
      throw new Error('Reminder refused')
    }

    return { success: true }
  })
}

describe('fingerprints', () => {
  it('reads back the fingerprint written into the description', () => {
    const description = buildDescription('Report\n', 'https://run.test/1')

    expect(description).toContain('Last change found by https://run.test/1.')
    expect(readFingerprint(description)).toBe(fingerprintReport('Report'))
    expect(readFingerprint('no footer')).toBeNull()
  })
})

describe('findDoneState', () => {
  it('prefers the completed state named Done', () => {
    expect(findDoneState(states)?.id).toBe('state-done')
  })

  it('falls back to the first completed state', () => {
    expect(findDoneState(states.filter(state => state.name !== 'Done'))?.id)
      .toBe('state-shipped')
    expect(findDoneState([states[0]!])).toBeNull()
  })
})

describe('findTodoState', () => {
  it('opens a new alert in Todo, never in the Backlog', () => {
    expect(findTodoState(states)?.id).toBe('state-todo')
    expect(findTodoState(states.filter(state => state.name !== 'Todo'))?.id)
      .toBe('state-triage')
    expect(findTodoState([states[0]!])).toBeNull()
  })
})

describe('parsePriority', () => {
  it('accepts Linear priorities and refuses anything else', () => {
    expect(parsePriority(undefined)).toBe(DEFAULT_PRIORITY)
    expect(parsePriority('1')).toBe(1)
    expect(parsePriority('0')).toBe(0)
    expect(() => parsePriority('x')).toThrow('--priority must be')
    expect(() => parsePriority('5')).toThrow('--priority must be')
    expect(() => parsePriority('1.5')).toThrow('--priority must be')
  })
})

describe('planAlert', () => {
  const existing = { description: buildDescription('Same', '') }

  it('covers every case', () => {
    expect(planAlert({ existing: null, body: 'New', resolve: false }))
      .toBe('create')
    expect(planAlert({ existing, body: 'Same', resolve: false })).toBe('none')
    expect(planAlert({ existing, body: 'Changed', resolve: false }))
      .toBe('update')
    expect(planAlert({ existing, body: '', resolve: true })).toBe('close')
    expect(planAlert({ existing: null, body: '', resolve: true }))
      .toBe('none')
  })
})

describe('sendLinearAlert', () => {
  it('creates an assigned Todo issue once and reminds its owner', async () => {
    const request = createRequest(null)
    const result = await sendLinearAlert({
      request,
      teamKey: 'BES',
      title: 'Voice models to review',
      body: 'Report',
      priority: 2,
      runUrl: 'https://run.test/1',
      now,
    })

    expect(result).toEqual({
      action: 'create',
      issue: {
        id: 'issue-new',
        identifier: 'BES-1',
        url: 'https://linear.test/BES-1',
      },
      reminded: true,
    })
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining('issueCreate'),
      {
        input: {
          teamId: 'team-bes',
          title: 'Voice models to review',
          description: buildDescription('Report', 'https://run.test/1'),
          priority: 2,
          assigneeId: 'user-owner',
          stateId: 'state-todo',
        },
      },
      { retry: false },
    )
    expect(request).toHaveBeenLastCalledWith(
      expect.stringContaining('issueReminder'),
      { id: 'issue-new', reminderAt },
    )
  })

  it('keeps the alert when the reminder fails', async () => {
    const request = createRequest(null, { failReminder: true })
    const result = await sendLinearAlert({
      request,
      teamKey: 'BES',
      title: 'Voice models to review',
      body: 'Report',
      now,
    })

    expect(result.action).toBe('create')
    expect(result.reminded).toBe(false)
  })

  it('does nothing when the report did not change', async () => {
    const request = createRequest({
      id: 'issue-1',
      description: buildDescription('Report', 'https://run.test/1'),
      priority: 2,
      assignee: { id: 'user-owner' },
    })
    const result = await sendLinearAlert({
      request,
      teamKey: 'BES',
      title: 'Voice models to review',
      body: 'Report\n',
    })

    expect(result.action).toBe('none')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('updates and comments, keeping a priority someone chose', async () => {
    const request = createRequest({
      id: 'issue-1',
      description: buildDescription('Old', ''),
      priority: 4,
      assignee: null,
    })

    const result = await sendLinearAlert({
      request,
      teamKey: 'BES',
      title: 'Voice models to review',
      body: 'New',
      priority: 2,
      now,
    })

    expect(request).toHaveBeenCalledWith(
      expect.stringContaining('issueUpdate'),
      {
        id: 'issue-1',
        input: {
          description: buildDescription('New', ''),
          assigneeId: 'user-owner',
        },
      },
    )
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining('commentCreate'),
      { input: { issueId: 'issue-1', body: 'The report changed:\n\nNew' } },
    )
    expect(request).toHaveBeenLastCalledWith(
      expect.stringContaining('issueReminder'),
      { id: 'issue-1', reminderAt },
    )
    expect(result.reminded).toBe(true)
  })

  it('comments and moves the open alert to Done', async () => {
    const request = createRequest({
      id: 'issue-1',
      description: '',
      priority: 2,
      assignee: { id: 'user-owner' },
    })
    const result = await sendLinearAlert({
      request,
      teamKey: 'BES',
      title: 'Voice models to review',
      resolve: true,
    })

    expect(result.action).toBe('close')
    expect(request).toHaveBeenLastCalledWith(
      expect.stringContaining('issueUpdate'),
      { id: 'issue-1', input: { stateId: 'state-done' } },
    )
  })

  it('closes duplicates with the same title too', async () => {
    const request = createRequest([
      { id: 'issue-1', description: '', priority: 2, assignee: null },
      { id: 'issue-2', description: '', priority: 2, assignee: null },
    ])

    await sendLinearAlert({
      request,
      teamKey: 'BES',
      title: 'Voice models to review',
      resolve: true,
    })

    for (const id of ['issue-1', 'issue-2']) {
      expect(request).toHaveBeenCalledWith(
        expect.stringContaining('issueUpdate'),
        { id, input: { stateId: 'state-done' } },
      )
    }
  })

  it('fails on an unknown team', async () => {
    const request = vi.fn(async () => {
      return {
        viewer: { id: 'user-owner' },
        teams: { nodes: [] },
        issues: { nodes: [] },
      }
    })

    await expect(sendLinearAlert({
      request,
      teamKey: 'NOPE',
      title: 'Alert',
      body: 'Report',
    })).rejects.toThrow('Linear has no team with the key "NOPE".')
  })
})
