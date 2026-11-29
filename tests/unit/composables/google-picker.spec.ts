import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { EffectScope } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { GOOGLE_PICKER_LOAD_TIMEOUT_MS } from '../../../app/composables/google-picker'

const STATUS_URL = '/api/v1/google/connections'

const { fetchMock, statusMock, routedFetch } = vi.hoisted(() => {
  const tokenMock = vi.fn()
  const connectionMock = vi.fn()

  return {
    fetchMock: tokenMock,
    statusMock: connectionMock,
    routedFetch: vi.fn((url: string, options?: unknown) => {
      return url === '/api/v1/google/connections'
        ? connectionMock(url, options)
        : tokenMock(url, options)
    }),
  }
})

mockNuxtImport('$fetch', () => routedFetch)

function notConnected() {
  return { ...activeConnection(), connection: null }
}

function activeConnection(
  capabilities: string[] = ['identity', 'drive-picked'],
  isWorkspaceAccount = false,
) {
  return {
    connection: {
      clientMode: 'besidka',
      status: 'active',
      email: 'user@example.com',
      isWorkspaceAccount,
      capabilities,
      connectedAt: '2026-11-22T10:00:00.000Z',
    },
    canConnect: true,
    dedicatedClient: true,
    byo: null,
  }
}

interface FakeBuilderCall {
  token?: string
  key?: string
  appId?: string
  origin?: string
  maxItems?: number
  features: string[]
  views: Array<Record<string, unknown>>
}

type PickerCallback = (response: Record<string, unknown>) => void

const SCRIPT_URL = 'https://apis.google.com/js/api.js'

function httpError(status: number, message = 'Request failed') {
  return Object.assign(new Error(message), {
    status,
    data: { message, why: 'Because' },
  })
}

describe('useGooglePicker', () => {
  let appended: HTMLScriptElement[]
  let builderCall: FakeBuilderCall
  let pickerCallback: PickerCallback
  let picker: {
    setVisible: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
  }
  let gapiLoad: ReturnType<typeof vi.fn>

  function installPickerNamespace() {
    builderCall = { features: [], views: [] }
    picker = { setVisible: vi.fn(), dispose: vi.fn() }

    class DocsView {
      config: Record<string, unknown> = {}

      constructor(viewId?: string) {
        this.config.viewId = viewId
      }

      setIncludeFolders(value: boolean) {
        this.config.includeFolders = value

        return this
      }

      setSelectFolderEnabled(value: boolean) {
        this.config.selectFolderEnabled = value

        return this
      }

      setEnableDrives(value: boolean) {
        this.config.enableDrives = value

        return this
      }

      setOwnedByMe(value: boolean) {
        this.config.ownedByMe = value

        return this
      }

      setMode(value: string) {
        this.config.mode = value

        return this
      }

      setFileIds(value: string) {
        this.config.fileIds = value

        return this
      }

      setParent(value: string) {
        this.config.parent = value

        return this
      }

      setLabel(value: string) {
        this.config.label = value

        return this
      }
    }

    class DocsUploadView {
      config: Record<string, unknown> = { upload: true }

      setLabel(value: string) {
        this.config.label = value

        return this
      }
    }

    class PickerBuilder {
      addView(view: { config: Record<string, unknown> }) {
        builderCall.views.push(view.config)

        return this
      }

      enableFeature(feature: string) {
        builderCall.features.push(feature)

        return this
      }

      setMaxItems(value: number) {
        builderCall.maxItems = value

        return this
      }

      setOAuthToken(value: string) {
        builderCall.token = value

        return this
      }

      setDeveloperKey(value: string) {
        builderCall.key = value

        return this
      }

      setAppId(value: string) {
        builderCall.appId = value

        return this
      }

      setOrigin(value: string) {
        builderCall.origin = value

        return this
      }

      setCallback(callback: PickerCallback) {
        pickerCallback = callback

        return this
      }

      build() {
        return picker
      }
    }

    ;(window as any).google = {
      picker: {
        PickerBuilder,
        DocsView,
        DocsUploadView,
        DocsViewMode: { LIST: 'list', GRID: 'grid' },
        ViewId: { DOCS: 'docs' },
        Feature: {
          MULTISELECT_ENABLED: 'multiselect',
          SUPPORT_DRIVES: 'drives',
        },
        Action: {
          PICKED: 'picked',
          CANCEL: 'cancel',
          LOADED: 'loaded',
          ERROR: 'error',
        },
      },
    }
  }

  async function loadComposable(scope?: EffectScope) {
    vi.resetModules()

    const module = await import('../../../app/composables/google-picker')

    return scope
      ? scope.run(() => module.useGooglePicker())!
      : module.useGooglePicker()
  }

  async function settle() {
    for (let turn = 0; turn < 6; turn++) {
      await Promise.resolve()
    }
  }

  async function finishScriptLoad() {
    await settle()

    const script = appended.at(-1)!

    ;(window as any).gapi = { load: gapiLoad }
    script.onload?.(new Event('load'))
    await settle()
  }

  beforeEach(() => {
    appended = []
    gapiLoad = vi.fn((
      _library: string,
      options: { callback: () => void },
    ) => {
      installPickerNamespace()
      options.callback()
    })
    delete (window as any).gapi
    delete (window as any).google
    statusMock.mockReset()
    statusMock.mockResolvedValue(activeConnection())
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({
      accessToken: 'picker-token',
      apiKey: 'public-key',
      appId: '123456789012',
      expiresInSeconds: 3000,
    })
    const appendToHead = document.head.appendChild.bind(document.head)

    vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLScriptElement) {
        appended.push(node)

        return node
      }

      return appendToHead(node)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    delete (window as any).gapi
    delete (window as any).google
  })

  it('loads nothing until the user asks for Google Drive', async () => {
    await loadComposable()

    expect(appended).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks for a token, loads Google\'s script, then the picker library',
    async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/google/drive/picker-token',
        { method: 'POST' },
      )
      expect(appended).toHaveLength(1)
      expect(appended[0]!.src).toBe(SCRIPT_URL)
      expect(gapiLoad).toHaveBeenCalledWith('picker', expect.objectContaining({
        callback: expect.any(Function),
        onerror: expect.any(Function),
        timeout: expect.any(Number),
      }))

      pickerCallback({ action: 'cancel' })
      await pending
    })

  it('builds the classic picker with the server token and no sign-in library',
    async () => {
      const { pick } = await loadComposable()
      const pending = pick({ maxItems: 3 })

      await finishScriptLoad()

      expect(builderCall).toMatchObject({
        token: 'picker-token',
        key: 'public-key',
        appId: '123456789012',
        origin: window.location.origin,
        maxItems: 3,
        features: ['multiselect', 'drives'],
      })
      expect(picker.setVisible).toHaveBeenCalledWith(true)
      expect(appended.every((script) => {
        return !script.src.includes('accounts.google.com/gsi')
      })).toBe(true)

      pickerCallback({ action: 'cancel' })
      await pending
    })

  const RECENT_VIEW = {
    viewId: 'docs',
    includeFolders: false,
    mode: 'list',
    label: 'Recent',
  }
  const SHARED_WITH_ME_VIEW = {
    viewId: 'docs',
    includeFolders: false,
    ownedByMe: false,
    mode: 'list',
    label: 'Shared with me',
  }
  const MY_DRIVE_VIEW = {
    viewId: 'docs',
    includeFolders: true,
    selectFolderEnabled: false,
    parent: 'root',
    mode: 'list',
    label: 'My Drive',
  }
  const SHARED_DRIVES_VIEW = {
    viewId: 'docs',
    includeFolders: true,
    selectFolderEnabled: false,
    enableDrives: true,
    mode: 'list',
    label: 'Shared drives',
  }
  const UPLOAD_VIEW = { upload: true, label: 'Upload' }

  it('opens on Recent files and offers Shared with me, My Drive and Upload '
    + 'to a personal account, which has no Shared drives tab', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()

    expect(builderCall.views).toEqual([
      RECENT_VIEW,
      SHARED_WITH_ME_VIEW,
      MY_DRIVE_VIEW,
      UPLOAD_VIEW,
    ])
    expect(builderCall.features).toContain('multiselect')

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('adds the Shared drives tab, between My Drive and Upload, for a '
    + 'Workspace account', async () => {
    statusMock.mockResolvedValue(
      activeConnection(['identity', 'drive-picked'], true),
    )

    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()

    expect(builderCall.views).toEqual([
      RECENT_VIEW,
      SHARED_WITH_ME_VIEW,
      MY_DRIVE_VIEW,
      SHARED_DRIVES_VIEW,
      UPLOAD_VIEW,
    ])

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('hides the Shared drives tab when the server sends no flag', async () => {
    const connection = activeConnection()

    delete (connection.connection as Partial<typeof connection.connection>)
      .isWorkspaceAccount
    statusMock.mockResolvedValue(connection)

    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()

    expect(builderCall.views.map(view => view.label)).toEqual([
      'Recent',
      'Shared with me',
      'My Drive',
      'Upload',
    ])

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('opens one view with only the file ids, without shared drives or a parent',
    async () => {
      const { pick } = await loadComposable()
      const pending = pick({ fileIds: ['1FileFileFileFileFile01'] })

      await finishScriptLoad()

      expect(builderCall.views).toEqual([{
        viewId: 'docs',
        fileIds: '1FileFileFileFileFile01',
        mode: 'list',
      }])

      pickerCallback({ action: 'cancel' })
      await pending
    })

  it('drops the ids that are not Drive ids and joins the rest with commas',
    async () => {
      const { pick } = await loadComposable()
      const pending = pick({
        fileIds: ['1FileFileFileFileFile01', 'not an id', '1FileFileFileFileFile02'],
      })

      await finishScriptLoad()

      expect(builderCall.views[0]).toMatchObject({
        fileIds: '1FileFileFileFileFile01,1FileFileFileFileFile02',
      })

      pickerCallback({ action: 'cancel' })
      await pending
    })

  it('keeps the other tabs when one view cannot be built', async () => {
    statusMock.mockResolvedValue(
      activeConnection(['identity', 'drive-picked'], true),
    )

    const { pick } = await loadComposable()
    const pending = pick()

    await settle()
    delete (window as any).google

    const script = appended.at(-1)!

    ;(window as any).gapi = {
      load: vi.fn((_library: string, options: { callback: () => void }) => {
        installPickerNamespace()
        delete (window as any).google.picker.DocsUploadView
        options.callback()
      }),
    }
    script.onload?.(new Event('load'))
    await settle()

    expect(builderCall.views.map(view => view.label)).toEqual([
      'Recent',
      'Shared with me',
      'My Drive',
      'Shared drives',
    ])

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('keeps the My Drive tab, without a parent, when setParent does not '
    + 'exist any more', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await settle()

    const script = appended.at(-1)!

    ;(window as any).gapi = {
      load: vi.fn((_library: string, options: { callback: () => void }) => {
        installPickerNamespace()
        delete (window as any).google.picker.DocsView.prototype.setParent
        options.callback()
      }),
    }
    script.onload?.(new Event('load'))
    await settle()

    expect(builderCall.views[2]).toEqual({
      viewId: 'docs',
      includeFolders: true,
      selectFolderEnabled: false,
      mode: 'list',
      label: 'My Drive',
    })
    expect(builderCall.views).toHaveLength(4)

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('still opens when setLabel does not exist any more', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await settle()

    const script = appended.at(-1)!

    ;(window as any).gapi = {
      load: vi.fn((_library: string, options: { callback: () => void }) => {
        installPickerNamespace()

        const namespace = (window as any).google.picker

        delete namespace.DocsView.prototype.setLabel
        delete namespace.DocsUploadView.prototype.setLabel
        options.callback()
      }),
    }
    script.onload?.(new Event('load'))
    await settle()

    expect(builderCall.views).toHaveLength(4)
    expect(builderCall.views.every(view => view.label === undefined))
      .toBe(true)
    expect(picker.setVisible).toHaveBeenCalledWith(true)

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('never asks for more files than the cap', async () => {
    const { pick } = await loadComposable()
    const pending = pick({ maxItems: 50 })

    await finishScriptLoad()

    expect(builderCall.maxItems).toBe(5)

    pickerCallback({ action: 'cancel' })
    await pending
  })

  it('returns the picked files with their resource key and drops folders',
    async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      pickerCallback({
        action: 'picked',
        docs: [
          {
            id: 'file-1-aaaaaaaaaaaa',
            name: 'Plan',
            mimeType: 'application/vnd.google-apps.document',
            url: 'https://docs.google.com/document/d/file-1',
            resourceKey: 'key-1',
            driveSuccess: true,
          },
          {
            id: 'folder-1-aaaaaaaaaa',
            name: 'Folder',
            mimeType: 'application/vnd.google-apps.folder',
          },
          { id: 'file-2-aaaaaaaaaaaa', name: 'a.pdf', mimeType: 'application/pdf' },
        ],
      })

      const result = await pending

      expect(result).toEqual({
        status: 'picked',
        items: [
          {
            id: 'file-1-aaaaaaaaaaaa',
            name: 'Plan',
            mimeType: 'application/vnd.google-apps.document',
            url: 'https://docs.google.com/document/d/file-1',
            resourceKey: 'key-1',
          },
          {
            id: 'file-2-aaaaaaaaaaaa',
            name: 'a.pdf',
            mimeType: 'application/pdf',
          },
        ],
        rejected: [],
      })
      expect(JSON.stringify(result)).not.toContain('picker-token')
      expect(picker.dispose).toHaveBeenCalled()
    })

  it('reports the files Drive refused to share and keeps the others',
    async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      pickerCallback({
        action: 'picked',
        docs: [
          {
            id: 'bad-1-aaaaaaaaaaaaa',
            name: 'Locked',
            mimeType: 'application/pdf',
            driveSuccess: false,
            driveError: 'The file is not shared',
          },
          { id: 'ok-1-aaaaaaaaaaaaaa', name: 'Open', mimeType: 'text/plain' },
        ],
      })

      expect(await pending).toMatchObject({
        status: 'picked',
        items: [{ id: 'ok-1-aaaaaaaaaaaaaa' }],
        rejected: [{ name: 'Locked', error: 'The file is not shared' }],
      })
    })

  it('answers a Drive error when every picked file was refused', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()
    pickerCallback({
      action: 'picked',
      docs: [{
        id: 'bad-1-aaaaaaaaaaaaa',
        name: 'Locked',
        mimeType: 'application/pdf',
        driveSuccess: false,
        driveError: 'The file is not shared',
      }],
    })

    expect(await pending).toMatchObject({
      status: 'error',
      code: 'drive-error',
    })
  })

  it('returns canceled when the user closes the picker', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()
    pickerCallback({ action: 'cancel' })

    expect(await pending).toEqual({ status: 'canceled' })
    expect(picker.setVisible).toHaveBeenLastCalledWith(false)
    expect(picker.dispose).toHaveBeenCalled()
  })

  it('reports a blocked script and loads it again on the next try',
    async () => {
      const { pick } = await loadComposable()
      const first = pick()

      await settle()
      appended.at(-1)!.onerror?.(new Event('error'))

      expect(await first).toMatchObject({
        status: 'error',
        code: 'script-blocked',
      })

      const second = pick()

      await finishScriptLoad()

      expect(appended).toHaveLength(2)

      pickerCallback({ action: 'cancel' })
      await second
    })

  it('reports a script that never loads as a timeout', async () => {
    vi.useFakeTimers()

    const { pick } = await loadComposable()
    const pending = pick()

    await vi.advanceTimersByTimeAsync(20_000)

    expect(await pending).toMatchObject({ status: 'error', code: 'timeout' })
  })

  it('reports a picker library that fails to load as blocked', async () => {
    gapiLoad.mockImplementation((
      _library: string,
      options: { onerror: () => void },
    ) => {
      options.onerror()
    })

    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()

    expect(await pending).toMatchObject({
      status: 'error',
      code: 'script-blocked',
    })
  })

  it('asks the user to check the Google sign-in when the picker never opens',
    async () => {
      vi.useFakeTimers()

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()
      await vi.advanceTimersByTimeAsync(20_000)

      const result = await pending

      expect(result).toMatchObject({
        status: 'error',
        code: 'not-signed-in',
      })
      expect(JSON.stringify(result)).toContain('signed in to Google')
      expect(picker.dispose).toHaveBeenCalled()
    })

  it('asks for a reload when the page policy blocks Google\'s frame, '
    + 'instead of waiting for the timeout', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()

    const violation = new Event('securitypolicyviolation')

    Object.assign(violation, {
      violatedDirective: 'frame-src',
      blockedURI: 'https://docs.google.com/picker?x=1',
    })
    document.dispatchEvent(violation)

    const result = await pending

    expect(result).toMatchObject({ status: 'error', code: 'blocked' })
    expect(JSON.stringify(result)).toContain('Reload the page')
    expect(picker.dispose).toHaveBeenCalled()
  })

  it('ignores a policy violation that is not Google\'s frame', async () => {
    const { pick } = await loadComposable()
    const pending = pick()

    await finishScriptLoad()

    const violation = new Event('securitypolicyviolation')

    Object.assign(violation, {
      violatedDirective: 'frame-src',
      blockedURI: 'https://tracker.example/frame',
    })
    document.dispatchEvent(violation)
    pickerCallback({ action: 'cancel' })

    expect(await pending).toEqual({ status: 'canceled' })
  })

  it('does not time out once the picker has loaded, until it sits idle',
    async () => {
      vi.useFakeTimers()

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()
      pickerCallback({ action: 'loaded' })
      await vi.advanceTimersByTimeAsync(60_000)

      pickerCallback({ action: 'cancel' })

      expect(await pending).toEqual({ status: 'canceled' })
    })

  it('gives up on a picker left open for fifteen minutes', async () => {
    vi.useFakeTimers()

    const { pick } = await loadComposable()
    const pending = pick()

    await vi.advanceTimersByTimeAsync(0)
    await finishScriptLoad()
    pickerCallback({ action: 'loaded' })
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000 + 1)

    expect(await pending).toMatchObject({ status: 'error', code: 'timeout' })
  })

  it('loads the library once and opens the picker again from the cache',
    async () => {
      const { pick } = await loadComposable()
      const first = pick()

      await finishScriptLoad()
      pickerCallback({ action: 'cancel' })
      await first

      const second = pick()

      await settle()
      pickerCallback({ action: 'cancel' })
      await second

      expect(appended).toHaveLength(1)
      expect(gapiLoad).toHaveBeenCalledTimes(1)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

  it('ignores a second request while the picker is open', async () => {
    const { pick, isPicking } = await loadComposable()
    const first = pick()

    await finishScriptLoad()

    expect(isPicking.value).toBe(true)
    expect(await pick()).toEqual({ status: 'canceled' })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    pickerCallback({ action: 'cancel' })
    await first

    expect(isPicking.value).toBe(false)
  })

  describe('the connection check', () => {
    function expectNothingFromGoogle() {
      expect(appended).toHaveLength(0)
      expect(fetchMock).not.toHaveBeenCalled()
      expect(gapiLoad).not.toHaveBeenCalled()
    }

    it('loads no script and asks for no token when not connected',
      async () => {
        statusMock.mockResolvedValue(notConnected())

        const { pick } = await loadComposable()
        const result = await pick()

        expect(result).toMatchObject({ status: 'error', code: 'not-connected' })
        expect(statusMock).toHaveBeenCalledWith(STATUS_URL, undefined)
        expectNothingFromGoogle()
      })

    it('loads no script and asks for no token when re-authorization is '
      + 'needed', async () => {
      const response = activeConnection()

      response.connection.status = 'needs_reauth'
      statusMock.mockResolvedValue(response)

      const { pick } = await loadComposable()

      expect(await pick()).toMatchObject({
        status: 'error',
        code: 'reauthorize',
      })
      expectNothingFromGoogle()
    })

    it('treats an active connection without the picked files capability '
      + 'as needing re-authorization', async () => {
      statusMock.mockResolvedValue(activeConnection(['identity']))

      const { pick } = await loadComposable()

      expect(await pick()).toMatchObject({
        status: 'error',
        code: 'reauthorize',
      })
      expectNothingFromGoogle()
    })

    it('shows an error and loads nothing when the status request fails',
      async () => {
        statusMock.mockRejectedValue(httpError(500, 'Status unavailable'))

        const { pick } = await loadComposable()
        const result = await pick()

        expect(result).toMatchObject({
          status: 'error',
          code: 'failed',
          message: 'Status unavailable',
        })
        expectNothingFromGoogle()
      })

    it('checks the status, then loads the script, then asks for the token',
      async () => {
        const { pick } = await loadComposable()
        const pending = pick()

        await settle()

        expect(statusMock).toHaveBeenCalledTimes(1)
        expect(appended).toHaveLength(1)
        expect(fetchMock).not.toHaveBeenCalled()

        await finishScriptLoad()

        expect(fetchMock).toHaveBeenCalledTimes(1)

        pickerCallback({ action: 'cancel' })
        await pending
      })

    it('checks again on every call and never trusts an earlier answer',
      async () => {
        const { pick } = await loadComposable()
        const first = pick()

        await finishScriptLoad()
        pickerCallback({ action: 'cancel' })
        await first

        statusMock.mockResolvedValue(notConnected())

        expect(await pick()).toMatchObject({ code: 'not-connected' })
        expect(statusMock).toHaveBeenCalledTimes(2)
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })

    it('shows the pending flag only when the check takes over 300 ms',
      async () => {
        vi.useFakeTimers()

        let resolveStatus: (value: unknown) => void = () => undefined

        statusMock.mockReturnValue(new Promise((resolve) => {
          resolveStatus = resolve
        }))

        const { pick, isCheckingConnection } = await loadComposable()
        const pending = pick()

        await vi.advanceTimersByTimeAsync(299)

        expect(isCheckingConnection.value).toBe(false)

        await vi.advanceTimersByTimeAsync(1)

        expect(isCheckingConnection.value).toBe(true)

        resolveStatus(notConnected())

        expect(await pending).toMatchObject({ code: 'not-connected' })
        expect(isCheckingConnection.value).toBe(false)
      })

    it('never shows the pending flag for a fast check', async () => {
      vi.useFakeTimers()
      statusMock.mockResolvedValue(notConnected())

      const { pick, isCheckingConnection } = await loadComposable()

      await pick()
      await vi.advanceTimersByTimeAsync(1000)

      expect(isCheckingConnection.value).toBe(false)
    })
  })

  describe('the token request', () => {
    it.each([
      [404, 'not-connected'],
      [409, 'reauthorize'],
      [503, 'not-configured'],
      [500, 'failed'],
    ])('maps a %s answer to %s and opens no picker', async (
      status,
      code,
    ) => {
      fetchMock.mockRejectedValue(httpError(status))

      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      expect(await pending).toMatchObject({ status: 'error', code })
      expect(builderCall.token).toBeUndefined()
    })

    it('mints the token only after Google\'s script has loaded', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await settle()

      expect(appended).toHaveLength(1)
      expect(fetchMock).not.toHaveBeenCalled()

      await finishScriptLoad()

      expect(fetchMock).toHaveBeenCalledTimes(1)

      pickerCallback({ action: 'cancel' })
      await pending
    })

    it('mints no token when the script is blocked', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await settle()
      appended.at(-1)!.onerror?.(new Event('error'))

      expect(await pending).toMatchObject({ code: 'script-blocked' })
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('the script tag', () => {
    it('sends no referrer to Google', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      expect(appended[0]!.referrerPolicy).toBe('no-referrer')

      pickerCallback({ action: 'cancel' })
      await pending
    })
  })

  describe('cleanup and focus', () => {
    it('closes an open picker when the owning scope is disposed', async () => {
      const scope = effectScope()
      const { pick } = await loadComposable(scope)
      const pending = pick()

      await finishScriptLoad()
      scope.stop()

      expect(await pending).toEqual({ status: 'canceled' })
      expect(picker.dispose).toHaveBeenCalled()
    })

    it('refuses to open after its scope is disposed', async () => {
      const scope = effectScope()
      const { pick } = await loadComposable(scope)

      scope.stop()

      expect(await pick()).toEqual({ status: 'canceled' })
      expect(appended).toHaveLength(0)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('returns focus to the tools button when the picker closes',
      async () => {
        const trigger = document.createElement('button')

        trigger.className = 'js-chat-input-tools-trigger'
        document.body.appendChild(trigger)

        const { pick } = await loadComposable()
        const pending = pick()

        await finishScriptLoad()
        pickerCallback({ action: 'cancel' })
        await pending

        expect(document.activeElement).toBe(trigger)

        trigger.remove()
      })
  })

  describe('the close controls', () => {
    const CLOSE_SELECTOR = '[data-testid="google-picker-close"]'

    function findCloseButton() {
      return document.body.querySelector<HTMLButtonElement>(CLOSE_SELECTOR)
    }

    function pressKey(key: string, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      })

      document.dispatchEvent(event)

      return event
    }

    function appendGoogleNodes() {
      const background = document.createElement('div')
      const dialog = document.createElement('div')

      background.className = 'picker-dialog-bg'
      dialog.className = 'picker-dialog'
      document.body.append(background, dialog)
    }

    afterEach(() => {
      findCloseButton()?.remove()
      document.body
        .querySelectorAll('.picker-dialog-bg, .picker-dialog')
        .forEach(node => node.remove())
    })

    it('shows a close button in the body once the picker is visible',
      async () => {
        const { pick } = await loadComposable()
        const pending = pick()

        expect(findCloseButton()).toBeNull()

        await finishScriptLoad()

        const button = findCloseButton()

        expect(button).not.toBeNull()
        expect(button!.parentElement).toBe(document.body)
        expect(button!.type).toBe('button')
        expect(button!.getAttribute('aria-label')).toBe('Close Google Drive')
        expect(button!.title).toBe('Close Google Drive')
        expect(button!.classList.contains('js-google-picker-close')).toBe(true)
        expect(button!.querySelector('svg')?.getAttribute('aria-hidden'))
          .toBe('true')
        expect(document.body.querySelectorAll(CLOSE_SELECTOR)).toHaveLength(1)

        pickerCallback({ action: 'cancel' })
        await pending
      })

    it('cancels, disposes the picker and removes the button when the '
      + 'button is clicked', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      findCloseButton()!.click()

      expect(await pending).toEqual({ status: 'canceled' })
      expect(picker.setVisible).toHaveBeenLastCalledWith(false)
      expect(picker.dispose).toHaveBeenCalled()
      expect(findCloseButton()).toBeNull()
    })

    it('cancels when Escape is pressed on the document', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      const event = pressKey('Escape')

      expect(event.defaultPrevented).toBe(true)
      expect(await pending).toEqual({ status: 'canceled' })
      expect(picker.dispose).toHaveBeenCalled()
      expect(findCloseButton()).toBeNull()
    })

    it('ignores every other key', async () => {
      const { pick, isPicking } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      const event = pressKey('Enter')

      expect(event.defaultPrevented).toBe(false)
      expect(isPicking.value).toBe(true)
      expect(picker.dispose).not.toHaveBeenCalled()
      expect(findCloseButton()).not.toBeNull()

      pickerCallback({ action: 'cancel' })
      await pending
    })

    it('answers a failure and removes the button when Google reports an '
      + 'error', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      pickerCallback({ action: 'error' })

      const result = await pending

      expect(result).toMatchObject({
        status: 'error',
        code: 'failed',
        message: 'Google Drive could not be opened',
      })
      expect(JSON.stringify(result)).toContain('Connectors page')
      expect(picker.dispose).toHaveBeenCalled()
      expect(findCloseButton()).toBeNull()
    })

    it('removes the button when the picker never opens and the load '
      + 'timeout fires', async () => {
      vi.useFakeTimers()

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()

      expect(findCloseButton()).not.toBeNull()

      await vi.advanceTimersByTimeAsync(GOOGLE_PICKER_LOAD_TIMEOUT_MS)

      expect(await pending).toMatchObject({ code: 'not-signed-in' })
      expect(findCloseButton()).toBeNull()
    })

    it('removes the button after a picked result', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      pickerCallback({
        action: 'picked',
        docs: [{ id: 'file-1-aaaaaaaaaaaa', name: 'a', mimeType: 'text/plain' }],
      })
      await pending

      expect(findCloseButton()).toBeNull()
    })

    it('removes the Google nodes that dispose left behind', async () => {
      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      appendGoogleNodes()

      expect(document.body.querySelectorAll('.picker-dialog-bg')).toHaveLength(1)
      expect(document.body.querySelectorAll('.picker-dialog')).toHaveLength(1)

      pickerCallback({ action: 'cancel' })
      await pending

      expect(document.body.querySelector('.picker-dialog-bg')).toBeNull()
      expect(document.body.querySelector('.picker-dialog')).toBeNull()
    })

    it('removes the button and the Escape listener when the owning scope '
      + 'is disposed', async () => {
      const scope = effectScope()
      const { pick } = await loadComposable(scope)
      const pending = pick()

      await finishScriptLoad()
      appendGoogleNodes()
      scope.stop()

      expect(await pending).toEqual({ status: 'canceled' })
      expect(findCloseButton()).toBeNull()
      expect(document.body.querySelector('.picker-dialog')).toBeNull()
      expect(pressKey('Escape').defaultPrevented).toBe(false)
    })

    it('stops other Escape handlers from running on a handled Escape',
      async () => {
        const otherHandler = vi.fn()

        window.addEventListener('keydown', otherHandler)

        const { pick } = await loadComposable()
        const pending = pick()

        await finishScriptLoad()
        pressKey('Escape')
        await pending

        window.removeEventListener('keydown', otherHandler)

        expect(otherHandler).not.toHaveBeenCalled()
      })

    it('ignores Escape while an input method is composing', async () => {
      const { pick, isPicking } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      const event = pressKey('Escape', { isComposing: true })

      expect(event.defaultPrevented).toBe(false)
      expect(isPicking.value).toBe(true)
      expect(findCloseButton()).not.toBeNull()

      pickerCallback({ action: 'cancel' })
      await pending
    })

    it('answers a failure and leaves no timer when the picker cannot be '
      + 'made visible', async () => {
      vi.useFakeTimers()
      gapiLoad.mockImplementation((
        _library: string,
        options: { callback: () => void },
      ) => {
        installPickerNamespace()
        picker.setVisible.mockImplementation((visible: boolean) => {
          if (visible) {
            throw new Error('cannot show')
          }
        })
        options.callback()
      })

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()

      expect(await pending).toMatchObject({
        status: 'error',
        code: 'failed',
        message: 'Google\'s file picker could not be opened',
      })
      expect(findCloseButton()).toBeNull()
      expect(vi.getTimerCount()).toBe(0)
      expect(picker.dispose).toHaveBeenCalled()
    })

    it('keeps one button and drops the first Escape listener on a second '
      + 'pick', async () => {
      const { pick } = await loadComposable()
      const first = pick()

      await finishScriptLoad()
      pressKey('Escape')
      await first

      expect(pressKey('Escape').defaultPrevented).toBe(false)

      const second = pick()

      await settle()

      expect(document.body.querySelectorAll(CLOSE_SELECTOR)).toHaveLength(1)

      pressKey('Escape')

      expect(await second).toEqual({ status: 'canceled' })
      expect(findCloseButton()).toBeNull()
    })

    it('keeps a picker node that existed before the pick and removes the '
      + 'ones added after', async () => {
      const existing = document.createElement('div')

      existing.className = 'picker-dialog'
      document.body.appendChild(existing)

      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      appendGoogleNodes()
      pickerCallback({ action: 'cancel' })
      await pending

      expect(existing.isConnected).toBe(true)
      expect(document.body.querySelectorAll('.picker-dialog')).toHaveLength(1)
      expect(document.body.querySelector('.picker-dialog-bg')).toBeNull()
    })

    it('still opens and cancels when Google offers no Action.ERROR',
      async () => {
        gapiLoad.mockImplementation((
          _library: string,
          options: { callback: () => void },
        ) => {
          installPickerNamespace()
          delete (window as any).google.picker.Action.ERROR
          options.callback()
        })

        const { pick, isPicking } = await loadComposable()
        const pending = pick()

        await finishScriptLoad()
        pickerCallback({})

        expect(isPicking.value).toBe(true)

        pickerCallback({ action: 'cancel' })

        expect(await pending).toEqual({ status: 'canceled' })
      })
  })

  describe('the installed iPhone app', () => {
    const HINT_SELECTOR = '[data-testid="google-picker-installed-app-hint"]'
    const IPHONE_USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like'
      + ' Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0'
      + ' Mobile/15E148 Safari/604.1'

    function findHint() {
      return document.body.querySelector<HTMLElement>(HINT_SELECTOR)
    }

    function findHide() {
      return document.body.querySelector<HTMLButtonElement>(
        '[data-testid="google-picker-installed-app-hint-hide"]',
      )
    }

    function findClose() {
      return document.body.querySelector<HTMLButtonElement>(
        '[data-testid="google-picker-close"]',
      )
    }

    function pressEscape() {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }))
    }

    function stubInstalledApp() {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_USER_AGENT)
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    }

    function stubIphoneSafariTab() {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_USER_AGENT)
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
    }

    afterEach(() => {
      vi.unstubAllGlobals()
      findHint()?.remove()
      findClose()?.remove()
    })

    it('mounts a hint bar next to the close button', async () => {
      stubInstalledApp()

      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()

      const hint = findHint()

      expect(hint).not.toBeNull()
      expect(hint!.parentElement).toBe(document.body)
      expect(hint!.getAttribute('role')).toBe('status')
      expect(hint!.classList.contains('js-google-picker-installed-app-hint'))
        .toBe(true)
      expect(hint!.textContent).toContain('Safari')
      expect(hint!.textContent).toContain(`Safari at ${window.location.host},`)
      expect(hint!.textContent).not.toContain('besidka.com')
      expect(findClose()).not.toBeNull()
      expect(findHide()!.textContent).toBe('Hide')
      expect(hint!.contains(findHide())).toBe(true)
      expect(document.body.querySelectorAll(HINT_SELECTOR)).toHaveLength(1)

      pickerCallback({ action: 'cancel' })
      await pending
    })

    it('hides only the hint with Hide and keeps the picker open', async () => {
      stubInstalledApp()

      const { pick, isPicking } = await loadComposable()
      const pending = pick()
      const onSettled = vi.fn()

      pending.then(onSettled)
      await finishScriptLoad()
      findHide()!.click()
      await settle()

      expect(findHint()).toBeNull()
      expect(findHide()).toBeNull()
      expect(findClose()).not.toBeNull()
      expect(onSettled).not.toHaveBeenCalled()
      expect(isPicking.value).toBe(true)
      expect(picker.dispose).not.toHaveBeenCalled()

      pickerCallback({ action: 'cancel' })

      expect(await pending).toEqual({ status: 'canceled' })
      expect(findClose()).toBeNull()
    })

    it('still answers installed-app after Hide when the close button is '
      + 'clicked', async () => {
      stubInstalledApp()

      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      findHide()!.click()
      findClose()!.click()

      expect(await pending).toMatchObject({
        status: 'error',
        code: 'installed-app',
      })
      expect(findHint()).toBeNull()
      expect(findClose()).toBeNull()
    })

    it('still answers installed-app after Hide when the picker never '
      + 'opens', async () => {
      stubInstalledApp()
      vi.useFakeTimers()

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()
      findHide()!.click()
      await vi.advanceTimersByTimeAsync(GOOGLE_PICKER_LOAD_TIMEOUT_MS)

      expect(await pending).toMatchObject({
        status: 'error',
        code: 'installed-app',
      })
      expect(findHint()).toBeNull()
    })

    it('answers installed-app and removes the hint when the close button '
      + 'is clicked', async () => {
      stubInstalledApp()

      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      findClose()!.click()

      expect(await pending).toMatchObject({
        status: 'error',
        code: 'installed-app',
        message: 'Google Drive\'s picker may not work in the installed app',
      })
      expect(findHint()).toBeNull()
      expect(findClose()).toBeNull()
      expect(picker.dispose).toHaveBeenCalled()
    })

    it('answers installed-app instead of not-signed-in when the picker '
      + 'never opens', async () => {
      stubInstalledApp()
      vi.useFakeTimers()

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()

      expect(findHint()).not.toBeNull()

      await vi.advanceTimersByTimeAsync(GOOGLE_PICKER_LOAD_TIMEOUT_MS)

      const result = await pending

      expect(result).toMatchObject({ status: 'error', code: 'installed-app' })
      expect(JSON.stringify(result)).toContain(
        `open ${window.location.host} in Safari`,
      )
      expect(JSON.stringify(result)).not.toContain('besidka.com')
      expect(findHint()).toBeNull()
    })

    it('keeps Escape a plain cancel and removes the hint', async () => {
      stubInstalledApp()

      const { pick } = await loadComposable()
      const pending = pick()

      await finishScriptLoad()
      pressEscape()

      expect(await pending).toEqual({ status: 'canceled' })
      expect(findHint()).toBeNull()
    })

    it('keeps Google\'s own Cancel a plain cancel and removes the hint',
      async () => {
        stubInstalledApp()

        const { pick } = await loadComposable()
        const pending = pick()

        await finishScriptLoad()
        pickerCallback({ action: 'cancel' })

        expect(await pending).toEqual({ status: 'canceled' })
        expect(findHint()).toBeNull()
      })

    it('removes the hint after a picked result and after a Google error',
      async () => {
        stubInstalledApp()

        const { pick } = await loadComposable()
        const picked = pick()

        await finishScriptLoad()
        pickerCallback({
          action: 'picked',
          docs: [{
            id: 'file-1-aaaaaaaaaaaa',
            name: 'a',
            mimeType: 'text/plain',
          }],
        })

        expect(await picked).toMatchObject({ status: 'picked' })
        expect(findHint()).toBeNull()

        const failed = pick()

        await settle()
        pickerCallback({ action: 'error' })

        expect(await failed).toMatchObject({ code: 'failed' })
        expect(findHint()).toBeNull()
      })

    it('removes the hint when the owning scope is disposed', async () => {
      stubInstalledApp()

      const scope = effectScope()
      const { pick } = await loadComposable(scope)
      const pending = pick()

      await finishScriptLoad()

      expect(findHint()).not.toBeNull()

      scope.stop()

      expect(await pending).toEqual({ status: 'canceled' })
      expect(findHint()).toBeNull()
    })

    it('shows no hint and keeps the old results in an iPhone Safari tab',
      async () => {
        stubIphoneSafariTab()
        vi.useFakeTimers()

        const { pick } = await loadComposable()
        const closed = pick()

        await vi.advanceTimersByTimeAsync(0)
        await finishScriptLoad()

        expect(findHint()).toBeNull()

        findClose()!.click()

        expect(await closed).toEqual({ status: 'canceled' })

        const idle = pick()

        await vi.advanceTimersByTimeAsync(0)
        await settle()
        await vi.advanceTimersByTimeAsync(GOOGLE_PICKER_LOAD_TIMEOUT_MS)

        expect(await idle).toMatchObject({
          status: 'error',
          code: 'not-signed-in',
        })
        expect(findHint()).toBeNull()
      })
  })

  describe('the idle timeout', () => {
    it('never outlives the access token', async () => {
      vi.useFakeTimers()
      fetchMock.mockResolvedValue({
        accessToken: 'picker-token',
        apiKey: 'public-key',
        appId: '123456789012',
        expiresInSeconds: 120,
      })

      const { pick } = await loadComposable()
      const pending = pick()

      await vi.advanceTimersByTimeAsync(0)
      await finishScriptLoad()
      pickerCallback({ action: 'loaded' })
      await vi.advanceTimersByTimeAsync(121_000)

      expect(await pending).toMatchObject({ status: 'error', code: 'timeout' })
    })
  })
})
