import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SAVE_RUN_CODE_FILES_NOTE,
  SAVE_RUN_CODE_FILES_PENDING_TEXT,
  createRunCodeSaveBridge,
  createSaveRunCodeFilesTool,
  describeRunCodeSaveResult,
} from '~~/server/utils/code-execution/save-files-tool'

const RESULT = {
  saved: [{
    fileId: 'f1',
    filename: 'crop-1.png',
    mediaType: 'image/png',
  }],
  skipped: [{ filename: 'draft.zip', reason: 'type-not-allowed' as const }],
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createRunCodeSaveBridge', () => {
  it('hands a result to a tool that waits for it', async () => {
    const bridge = createRunCodeSaveBridge()
    const waiting = bridge.waitForSave('call-1')

    bridge.resolveSave('call-1', RESULT)

    await expect(waiting).resolves.toEqual(RESULT)
  })

  it('keeps a result that arrives before the tool asks', async () => {
    const bridge = createRunCodeSaveBridge()

    bridge.resolveSave('call-1', RESULT)

    await expect(bridge.waitForSave('call-1')).resolves.toEqual(RESULT)
  })

  it('answers null after the timeout', async () => {
    vi.useFakeTimers()

    const bridge = createRunCodeSaveBridge()
    const waiting = bridge.waitForSave('call-1', 1000)

    await vi.advanceTimersByTimeAsync(1000)

    await expect(waiting).resolves.toBeNull()
  })

  it('answers null to every waiting tool once the stream ends', async () => {
    const bridge = createRunCodeSaveBridge()
    const first = bridge.waitForSave('call-1')
    const second = bridge.waitForSave('call-2')

    bridge.settleAll()

    await expect(first).resolves.toBeNull()
    await expect(second).resolves.toBeNull()
    await expect(bridge.waitForSave('call-3')).resolves.toBeNull()
  })
})

describe('describeRunCodeSaveResult', () => {
  it('lists saved ids and the files that were not saved', () => {
    expect(describeRunCodeSaveResult(RESULT)).toEqual({
      status: 'saved',
      saved: [{ fileId: 'f1', name: 'crop-1.png' }],
      notSaved: [{ name: 'draft.zip', reason: 'type not allowed' }],
      message: SAVE_RUN_CODE_FILES_NOTE,
    })
  })

  it('tells the model not to use ids when nothing answered', () => {
    expect(describeRunCodeSaveResult(null)).toEqual({
      status: 'pending',
      message: SAVE_RUN_CODE_FILES_PENDING_TEXT,
    })
  })

  it('says so when there was nothing new to save', () => {
    expect(describeRunCodeSaveResult({ saved: [], skipped: [] }).message)
      .toContain('No new files')
  })
})

describe('createSaveRunCodeFilesTool', () => {
  it('waits for the transform by tool call id and needs a follow-up turn', async () => {
    const bridge = createRunCodeSaveBridge()
    const tools = createSaveRunCodeFilesTool({ bridge })
    const saveTool = tools.save_run_code_files as unknown as {
      execute: (input: object, options: { toolCallId: string }) => unknown
      requiresFollowUpTurn?: boolean
    }

    expect(saveTool.requiresFollowUpTurn).toBe(true)

    const output = saveTool.execute({}, { toolCallId: 'call-9' })

    bridge.resolveSave('call-9', RESULT)

    await expect(output).resolves.toMatchObject({
      status: 'saved',
      saved: [{ fileId: 'f1', name: 'crop-1.png' }],
    })
  })
})
