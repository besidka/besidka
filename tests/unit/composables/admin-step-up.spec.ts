import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  resolveAdminStepUp,
  useAdminStepUpOpen,
  withAdminStepUp,
} from '../../../app/composables/admin-step-up'

function stepUpError() {
  return Object.assign(new Error('Forbidden'), {
    status: 403,
    data: {
      message: 'Confirm it\'s you',
      status: 403,
      data: { code: 'admin_step_up_required' },
    },
  })
}

describe('withAdminStepUp', () => {
  afterEach(() => {
    resolveAdminStepUp(false)
  })

  it('asks for nothing when the change goes through', async () => {
    await expect(withAdminStepUp(async () => 'saved')).resolves.toBe('saved')
    expect(useAdminStepUpOpen().value).toBe(false)
  })

  it('passes any other error on without a dialog', async () => {
    const change = vi.fn().mockRejectedValue(new Error('Conflict'))

    await expect(withAdminStepUp(change)).rejects.toThrow('Conflict')
    expect(change).toHaveBeenCalledOnce()
    expect(useAdminStepUpOpen().value).toBe(false)
  })

  it('runs the change again once a code is confirmed', async () => {
    const change = vi.fn()
      .mockRejectedValueOnce(stepUpError())
      .mockResolvedValue('saved')
    const result = withAdminStepUp(change)

    await vi.waitFor(() => {
      expect(useAdminStepUpOpen().value).toBe(true)
    })
    resolveAdminStepUp(true)

    await expect(result).resolves.toBe('saved')
    expect(change).toHaveBeenCalledTimes(2)
    expect(useAdminStepUpOpen().value).toBe(false)
  })

  it('changes nothing when the dialog is closed', async () => {
    const change = vi.fn().mockRejectedValue(stepUpError())
    const result = withAdminStepUp(change)

    await vi.waitFor(() => {
      expect(useAdminStepUpOpen().value).toBe(true)
    })
    resolveAdminStepUp(false)

    await expect(result).rejects.toThrow('Nothing was changed')
    expect(change).toHaveBeenCalledOnce()
  })

  it('answers every waiting change with one code', async () => {
    const changes = [vi.fn(), vi.fn()].map((change) => {
      return change
        .mockRejectedValueOnce(stepUpError())
        .mockResolvedValue('saved')
    })
    const results = Promise.all(changes.map(change => withAdminStepUp(change)))

    await vi.waitFor(() => {
      expect(changes[1]).toHaveBeenCalledOnce()
      expect(useAdminStepUpOpen().value).toBe(true)
    })
    await new Promise(resolve => setTimeout(resolve))
    resolveAdminStepUp(true)

    await expect(results).resolves.toEqual(['saved', 'saved'])
  })
})
