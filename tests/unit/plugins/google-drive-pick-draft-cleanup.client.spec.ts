import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import plugin from '../../../app/plugins/google-drive-pick-draft-cleanup.client'
import { GOOGLE_DRIVE_PICK_DRAFT_KEY } from '../../../app/composables/google-drive-pick-return'

describe('google-drive-pick-draft-cleanup plugin', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    window.sessionStorage.clear()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  function runPlugin() {
    const run = plugin as unknown as () => void

    run()
  }

  it('removes a leftover draft when the URL is not a Picker return', () => {
    window.sessionStorage.setItem(GOOGLE_DRIVE_PICK_DRAFT_KEY, '{}')
    window.localStorage.setItem(GOOGLE_DRIVE_PICK_DRAFT_KEY, '{}')
    window.history.replaceState({}, '', '/chats/new?project=p1')

    runPlugin()

    expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
      .toBeNull()
    expect(window.localStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
      .toBeNull()
  })

  it('keeps the draft on a Picker return', () => {
    window.sessionStorage.setItem(GOOGLE_DRIVE_PICK_DRAFT_KEY, '{}')
    window.history.replaceState({}, '', '/chats/new?google-drive-pick=canceled')

    runPlugin()

    expect(window.sessionStorage.getItem(GOOGLE_DRIVE_PICK_DRAFT_KEY))
      .toBe('{}')
  })
})
