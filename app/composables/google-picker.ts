import { parseError } from 'evlog'
import {
  GOOGLE_DRIVE_FOLDER_MIME_TYPE,
  GOOGLE_DRIVE_PICK_MAX,
  isDriveFileId,
} from '#shared/utils/google-drive'
import {
  buildGoogleDrivePickReturnPath,
  isGoogleDrivePickReturnPath,
  resolveGooglePickerMode,
} from '#shared/utils/google-drive-pick'
import type { ResolvedGooglePickerMode } from '#shared/utils/google-drive-pick'
import { isIosDevice } from '~/composables/ios-in-app-browser'

export const GOOGLE_API_SCRIPT_URL = 'https://apis.google.com/js/api.js'
export const GOOGLE_PICKER_SCRIPT_TIMEOUT_MS = 15_000
export const GOOGLE_PICKER_LOAD_TIMEOUT_MS = 20_000
export const GOOGLE_PICKER_IDLE_TIMEOUT_MS = 15 * 60 * 1000
export const GOOGLE_PICKER_STATUS_INDICATOR_DELAY_MS = 300

const GOOGLE_API_SCRIPT_SELECTOR = 'script[data-google-api-script]'

export type GooglePickerFailure
  = | 'not-connected'
    | 'reauthorize'
    | 'not-configured'
    | 'script-blocked'
    | 'blocked'
    | 'not-signed-in'
    | 'installed-app'
    | 'timeout'
    | 'drive-error'
    | 'reply-streaming'
    | 'failed'

export interface PickedDriveItem {
  id: string
  name: string
  mimeType: string
  resourceKey?: string
  url?: string
}

export interface RejectedDriveItem {
  name: string
  error: string
}

export type GooglePickerResult
  = | {
    status: 'picked'
    items: PickedDriveItem[]
    rejected: RejectedDriveItem[]
  }
  | { status: 'canceled' }
  | { status: 'redirecting' }
  | {
    status: 'error'
    code: GooglePickerFailure
    message: string
    why?: string
  }

interface PickerDocumentLike {
  id?: string
  name?: string
  mimeType?: string
  url?: string
  resourceKey?: string
  driveSuccess?: boolean
  driveError?: string
}

interface PickerResponseLike {
  action?: string
  docs?: PickerDocumentLike[]
}

interface PickerLike {
  setVisible: (visible: boolean) => PickerLike
  dispose: () => void
}

interface PickerViewLike {
  setLabel?: (label: string) => unknown
}

interface DocsViewLike extends PickerViewLike {
  setIncludeFolders: (include: boolean) => DocsViewLike
  setSelectFolderEnabled: (enabled: boolean) => DocsViewLike
  setEnableDrives: (enabled: boolean) => DocsViewLike
  setOwnedByMe: (isOwnedByMe: boolean) => DocsViewLike
  setMode: (mode: string) => DocsViewLike
  setFileIds: (fileIds: string) => DocsViewLike
  setParent?: (parentId: string) => DocsViewLike
}

interface PickerBuilderLike {
  addView: (view: PickerViewLike) => PickerBuilderLike
  enableFeature: (feature: string) => PickerBuilderLike
  setMaxItems: (maximum: number) => PickerBuilderLike
  setOAuthToken: (token: string) => PickerBuilderLike
  setDeveloperKey: (key: string) => PickerBuilderLike
  setAppId: (appId: string) => PickerBuilderLike
  setOrigin: (origin: string) => PickerBuilderLike
  setCallback: (
    callback: (response: PickerResponseLike) => void,
  ) => PickerBuilderLike
  build: () => PickerLike
}

interface GooglePickerNamespace {
  PickerBuilder: new () => PickerBuilderLike
  DocsView: new (viewId?: string) => DocsViewLike
  DocsUploadView?: new () => PickerViewLike
  DocsViewMode?: { LIST: string }
  ViewId: { DOCS: string }
  Feature: { MULTISELECT_ENABLED: string, SUPPORT_DRIVES: string }
  Action: {
    PICKED: string
    CANCEL: string
    LOADED?: string
    ERROR?: string
  }
}

interface GoogleGlobals {
  gapi?: {
    load: (
      library: string,
      options: {
        callback: () => void
        onerror: () => void
        timeout: number
        ontimeout: () => void
      },
    ) => void
  }
  google?: { picker?: GooglePickerNamespace }
}

interface PickerToken {
  accessToken: string
  apiKey: string
  appId: string
  expiresInSeconds: number
}

const TOOLS_TRIGGER_SELECTOR = '.js-chat-input-tools-trigger'

function returnFocusToToolsButton() {
  document.querySelector<HTMLElement>(TOOLS_TRIGGER_SELECTOR)?.focus()
}

let pickerLibraryLoad: Promise<void> | null = null

function readGlobals(): GoogleGlobals {
  return window as unknown as GoogleGlobals
}

function loadGoogleApiScript(): Promise<void> {
  if (readGlobals().gapi) {
    return Promise.resolve()
  }

  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const timer = setTimeout(() => {
      script.remove()
      reject(new Error('script-timeout'))
    }, GOOGLE_PICKER_SCRIPT_TIMEOUT_MS)

    script.src = GOOGLE_API_SCRIPT_URL
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.dataset.googleApiScript = 'true'
    script.onload = () => {
      clearTimeout(timer)
      resolve()
    }
    script.onerror = () => {
      clearTimeout(timer)
      script.remove()
      reject(new Error('script-blocked'))
    }
    document.head
      .querySelectorAll(GOOGLE_API_SCRIPT_SELECTOR)
      .forEach(stale => stale.remove())
    document.head.appendChild(script)
  })
}

function loadPickerLibrary(): Promise<void> {
  if (readGlobals().google?.picker) {
    return Promise.resolve()
  }

  if (pickerLibraryLoad) {
    return pickerLibraryLoad
  }

  async function load(): Promise<void> {
    try {
      await loadGoogleApiScript()
      await loadPickerFromGapi()
    } catch (exception) {
      pickerLibraryLoad = null

      throw exception
    }
  }

  pickerLibraryLoad = load()

  return pickerLibraryLoad
}

function loadPickerFromGapi(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const gapi = readGlobals().gapi

    if (!gapi) {
      reject(new Error('script-blocked'))

      return
    }

    gapi.load('picker', {
      callback: resolve,
      onerror: () => reject(new Error('script-blocked')),
      timeout: GOOGLE_PICKER_SCRIPT_TIMEOUT_MS,
      ontimeout: () => reject(new Error('script-timeout')),
    })
  })
}

function toFailure(
  code: GooglePickerFailure,
  message: string,
  why?: string,
): GooglePickerResult {
  return { status: 'error', code, message, why }
}

function readHttpStatus(exception: unknown): number | null {
  const record = exception as { status?: unknown, statusCode?: unknown }
  const status = record.status ?? record.statusCode

  return typeof status === 'number' ? status : null
}

async function fetchPickerToken(): Promise<PickerToken | GooglePickerResult> {
  try {
    const response = await $fetch('/api/v1/google/drive/picker-token', {
      method: 'POST',
    })

    return {
      accessToken: response.accessToken,
      apiKey: response.apiKey,
      appId: response.appId,
      expiresInSeconds: response.expiresInSeconds,
    }
  } catch (exception) {
    const parsed = parseError(exception)
    const status = readHttpStatus(exception)

    if (status === 404) {
      return toFailure('not-connected', parsed.message, parsed.why)
    }

    if (status === 409) {
      return toFailure('reauthorize', parsed.message, parsed.why)
    }

    if (status === 503) {
      return toFailure('not-configured', parsed.message, parsed.why)
    }

    return toFailure(
      'failed',
      parsed.message || 'Google Drive could not be opened',
      parsed.why,
    )
  }
}

interface DriveConnectionCheck {
  failure: GooglePickerResult | null
  hasSharedDrives: boolean
}

function refused(failure: GooglePickerResult): DriveConnectionCheck {
  return { failure, hasSharedDrives: false }
}

/**
 * The status check before the Picker loads. `hasSharedDrives` is the
 * server's `isWorkspaceAccount` for the connection: a personal Google
 * account has no shared drives, so the Picker gets that tab only for a
 * Workspace account.
 */
async function checkDriveConnection(): Promise<DriveConnectionCheck> {
  try {
    const response = await $fetch('/api/v1/google/connections')
    const connection = response.connection

    if (!connection) {
      return refused(toFailure('not-connected', 'Google Drive is not connected'))
    }

    if (
      connection.status !== 'active'
      || !connection.capabilities.includes('drive-picked')
    ) {
      return refused(toFailure(
        'reauthorize',
        'Google Drive needs to be connected again',
      ))
    }

    return {
      failure: null,
      hasSharedDrives: connection.isWorkspaceAccount === true,
    }
  } catch (exception) {
    const parsed = parseError(exception)

    return refused(toFailure(
      'failed',
      parsed.message || 'Google Drive could not be opened',
      parsed.why,
    ))
  }
}

export const GOOGLE_PICKER_REPLY_STREAMING_MESSAGE
  = 'Wait until the reply finishes, then pick from Google Drive.'

export interface GooglePickOptions {
  maxItems?: number
  fileIds?: readonly string[]
  isReplyStreaming?: boolean
  onBeforeRedirect?: () => void
}

/**
 * The Picker this browser gets: the owner's `googlePickerMode` switch,
 * with `auto` resolved from the user agent (`resolveGooglePickerMode`).
 */
export function readGooglePickerMode(): ResolvedGooglePickerMode {
  if (!import.meta.client) {
    return 'iframe'
  }

  const userAgent = navigator.userAgent

  return resolveGooglePickerMode(
    useRuntimeConfig().public.googlePickerMode,
    { userAgent, isIosDevice: isIosDevice(userAgent) },
  )
}

async function startRedirectPick(
  returnTo: string,
  maxItems: number,
  fileIds: readonly string[],
): Promise<string | GooglePickerResult> {
  try {
    const response = await $fetch('/api/v1/google/drive/pick/start', {
      method: 'POST',
      body: {
        returnTo,
        maxItems,
        ...(fileIds.length > 0 ? { fileIds: [...fileIds] } : {}),
      },
    })

    return response.url
  } catch (exception) {
    const parsed = parseError(exception)
    const status = readHttpStatus(exception)

    if (status === 404) {
      return toFailure('not-connected', parsed.message, parsed.why)
    }

    if (status === 409) {
      return toFailure('reauthorize', parsed.message, parsed.why)
    }

    return toFailure(
      'failed',
      parsed.message || 'Google Drive could not be opened',
      parsed.why,
    )
  }
}

function isPickerToken(
  value: PickerToken | GooglePickerResult,
): value is PickerToken {
  return 'accessToken' in value
}

function collectPickedItems(response: PickerResponseLike): GooglePickerResult {
  const items: PickedDriveItem[] = []
  const rejected: RejectedDriveItem[] = []

  for (const doc of response.docs ?? []) {
    const name = doc.name || 'Google Drive file'

    if (doc.driveSuccess === false) {
      rejected.push({
        name,
        error: doc.driveError || 'Google Drive did not share this file',
      })

      continue
    }

    if (
      !doc.id
      || !doc.mimeType
      || doc.mimeType === GOOGLE_DRIVE_FOLDER_MIME_TYPE
    ) {
      continue
    }

    items.push({
      id: doc.id,
      name,
      mimeType: doc.mimeType,
      ...(doc.resourceKey ? { resourceKey: doc.resourceKey } : {}),
      ...(doc.url ? { url: doc.url } : {}),
    })
  }

  if (items.length === 0 && rejected.length > 0) {
    return toFailure(
      'drive-error',
      'Google Drive did not share the file you picked',
      rejected[0]?.error,
    )
  }

  if (items.length === 0) {
    return { status: 'canceled' }
  }

  return { status: 'picked', items, rejected }
}

export const GOOGLE_PICKER_VIEW_LABELS = {
  recent: 'Recent',
  myDrive: 'My Drive',
  sharedWithMe: 'Shared with me',
  sharedDrives: 'Shared drives',
  upload: 'Upload',
} as const

function labelView<View extends PickerViewLike>(
  view: View,
  label: string,
): View {
  view.setLabel?.(label)

  return view
}

function listMode(
  picker: GooglePickerNamespace,
  view: DocsViewLike,
): DocsViewLike {
  const mode = picker.DocsViewMode?.LIST

  return mode ? view.setMode(mode) : view
}

function startAtRoot(view: DocsViewLike): DocsViewLike {
  return view.setParent?.('root') ?? view
}

type PickerViewFactory = (picker: GooglePickerNamespace) => PickerViewLike

const recentView: PickerViewFactory = (picker) => {
  return labelView(
    listMode(
      picker,
      new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(false),
    ),
    GOOGLE_PICKER_VIEW_LABELS.recent,
  )
}

const sharedWithMeView: PickerViewFactory = (picker) => {
  return labelView(
    listMode(
      picker,
      new picker.DocsView(picker.ViewId.DOCS)
        .setIncludeFolders(false)
        .setOwnedByMe(false),
    ),
    GOOGLE_PICKER_VIEW_LABELS.sharedWithMe,
  )
}

const myDriveView: PickerViewFactory = (picker) => {
  return labelView(
    listMode(
      picker,
      startAtRoot(
        new picker.DocsView(picker.ViewId.DOCS)
          .setIncludeFolders(true)
          .setSelectFolderEnabled(false),
      ),
    ),
    GOOGLE_PICKER_VIEW_LABELS.myDrive,
  )
}

const sharedDrivesView: PickerViewFactory = (picker) => {
  return labelView(
    listMode(
      picker,
      new picker.DocsView(picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setEnableDrives(true),
    ),
    GOOGLE_PICKER_VIEW_LABELS.sharedDrives,
  )
}

const uploadView: PickerViewFactory = (picker) => {
  if (!picker.DocsUploadView) {
    throw new Error('upload-view-missing')
  }

  return labelView(
    new picker.DocsUploadView(),
    GOOGLE_PICKER_VIEW_LABELS.upload,
  )
}

function tabFactories(hasSharedDrives: boolean): PickerViewFactory[] {
  return [
    recentView,
    sharedWithMeView,
    myDriveView,
    ...(hasSharedDrives ? [sharedDrivesView] : []),
    uploadView,
  ]
}

function buildSingleFileView(
  picker: GooglePickerNamespace,
  fileIds: readonly string[],
): PickerViewLike {
  return listMode(
    picker,
    new picker.DocsView(picker.ViewId.DOCS).setFileIds(fileIds.join(',')),
  )
}

/**
 * The tabs of the Picker, each built on its own so that a method Google
 * changed or removed drops one tab and never the Picker. Without file ids:
 * Recent (files only, no folders, no owner filter so files shared with the
 * user are included, list mode), Shared with me (`setOwnedByMe(false)`, no
 * folders: Google ignores the owner filter when folders are included), My
 * Drive (folders shown but not selectable, opened at the root with
 * `setParent('root')` when Google offers it), Shared drives
 * (`setEnableDrives(true)`, which must not be combined with the owner filter;
 * built only when `options.hasSharedDrives` is true, because a personal
 * Google account has none and the tab would always be empty) and Upload
 * (`DocsUploadView`).
 * With file ids, one view that holds only those files (`setFileIds`, which
 * Google says is overridden by `setEnableDrives` and `setParent`, so neither
 * is set): the user confirms the file once and the Picker grants Besidka
 * access to it. If no view could be built at all, the plain Drive view is
 * returned instead; for a single file it is not limited to that file. A view
 * that builds but shows nothing, which is what Google does for a file the
 * connected account cannot open, is the user's to fix: the link suggestion
 * says to open the file in Google Drive first.
 */
export function buildPickerViews(
  picker: GooglePickerNamespace,
  fileIds: readonly string[] = [],
  options: { hasSharedDrives?: boolean } = {},
): PickerViewLike[] {
  const factories: readonly PickerViewFactory[] = fileIds.length > 0
    ? [pickerNamespace => buildSingleFileView(pickerNamespace, fileIds)]
    : tabFactories(options.hasSharedDrives === true)
  const views: PickerViewLike[] = []

  for (const factory of factories) {
    try {
      views.push(factory(picker))
    } catch {
      continue
    }
  }

  if (views.length > 0) {
    return views
  }

  return [new picker.DocsView(picker.ViewId.DOCS)]
}

const GOOGLE_PICKER_CLOSE_LABEL = 'Close Google Drive'
const GOOGLE_PICKER_CLOSE_CLASSES = [
  'js-google-picker-close btn btn-circle btn-sm fixed shadow-lg',
  'right-[max(0.75rem,env(safe-area-inset-right))]',
  'top-[max(0.75rem,env(safe-area-inset-top))]',
  'z-[2147483647]',
].join(' ')
const GOOGLE_PICKER_GUIDANCE_MESSAGE = 'Google Drive needs one more step'
const GOOGLE_PICKER_COOKIES_GUIDANCE
  = 'Google asks to allow cookies? Tap Allow cookies.'
const GOOGLE_PICKER_INSTALLED_APP_GUIDANCE
  = `${GOOGLE_PICKER_COOKIES_GUIDANCE} Google says it can't access your `
    + 'account? Disconnect Google Drive on the Connectors page, then Connect '
    + 'it again in this app.'
const GOOGLE_PICKER_BROWSER_GUIDANCE
  = `${GOOGLE_PICKER_COOKIES_GUIDANCE} Google says it can't access your `
    + 'account? Sign in to Google in this browser, then try again.'
const GOOGLE_PICKER_OPEN_CLASS = 'js-google-picker-open'
const GOOGLE_PICKER_LEFTOVER_SELECTOR = '.picker-dialog-bg, .picker-dialog'
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

function buildCloseIcon(): SVGSVGElement {
  const icon = document.createElementNS(SVG_NAMESPACE, 'svg')
  const strokes = [
    { x1: '3', y1: '3', x2: '13', y2: '13' },
    { x1: '13', y1: '3', x2: '3', y2: '13' },
  ]

  icon.setAttribute('viewBox', '0 0 16 16')
  icon.setAttribute('width', '16')
  icon.setAttribute('height', '16')
  icon.setAttribute('fill', 'none')
  icon.setAttribute('stroke', 'currentColor')
  icon.setAttribute('stroke-width', '2')
  icon.setAttribute('stroke-linecap', 'round')
  icon.setAttribute('aria-hidden', 'true')

  for (const stroke of strokes) {
    const line = document.createElementNS(SVG_NAMESPACE, 'line')

    for (const [name, value] of Object.entries(stroke)) {
      line.setAttribute(name, value)
    }

    icon.appendChild(line)
  }

  return icon
}

function mountCloseButton(onClose: () => void): () => void {
  const button = document.createElement('button')

  button.type = 'button'
  button.className = GOOGLE_PICKER_CLOSE_CLASSES
  button.setAttribute('aria-label', GOOGLE_PICKER_CLOSE_LABEL)
  button.title = GOOGLE_PICKER_CLOSE_LABEL
  button.dataset.testid = 'google-picker-close'
  button.appendChild(buildCloseIcon())
  button.addEventListener('click', onClose)
  document.body.appendChild(button)

  return () => {
    button.removeEventListener('click', onClose)
    button.remove()
  }
}

function readGuidance(isInstalledApp: boolean): string {
  return isInstalledApp
    ? GOOGLE_PICKER_INSTALLED_APP_GUIDANCE
    : GOOGLE_PICKER_BROWSER_GUIDANCE
}

function toGuidanceFailure(isInstalledApp: boolean): GooglePickerResult {
  return toFailure(
    isInstalledApp ? 'installed-app' : 'not-signed-in',
    GOOGLE_PICKER_GUIDANCE_MESSAGE,
    readGuidance(isInstalledApp),
  )
}

function showGuidanceMessage(guidance: string) {
  useInfoMessage(GOOGLE_PICKER_GUIDANCE_MESSAGE, guidance)
}

function dismissGuidanceMessage(guidance: string) {
  const messages = useMessages()

  messages.value = messages.value.filter((message) => {
    return message.title !== GOOGLE_PICKER_GUIDANCE_MESSAGE
      || message.description !== guidance
  })
}

function listenForEscape(onEscape: () => void): () => void {
  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.isComposing) {
      return
    }

    event.preventDefault()
    event.stopImmediatePropagation()
    onEscape()
  }

  document.addEventListener('keydown', onKeydown, true)

  return () => {
    document.removeEventListener('keydown', onKeydown, true)
  }
}

function listPickerNodes(): Element[] {
  return Array.from(
    document.body.querySelectorAll(GOOGLE_PICKER_LEFTOVER_SELECTOR),
  )
}

function removeLeftoverPickerNodes(nodesBeforeOpen: ReadonlySet<Element>) {
  for (const node of listPickerNodes()) {
    if (!nodesBeforeOpen.has(node)) {
      node.remove()
    }
  }
}

function showPicker(
  token: PickerToken,
  maxItems: number,
  fileIds: readonly string[],
  hasSharedDrives: boolean,
  registerCancel: (cancel: () => void) => void,
): Promise<GooglePickerResult> {
  const picker = readGlobals().google?.picker

  if (!picker) {
    return Promise.resolve(toFailure(
      'script-blocked',
      'Google\'s file picker did not load',
    ))
  }

  return new Promise<GooglePickerResult>((resolve) => {
    const isInstalledApp = isIosInstalledApp()
    let isDisposed = false
    let instance: PickerLike | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let isSettled = false
    let removeCloseControls: (() => void) | null = null
    let isGuidanceShown = false
    let isLoaded = false
    let pickerNodesBeforeOpen: Set<Element> | null = null

    function finish(result: GooglePickerResult) {
      if (isSettled) {
        return
      }

      isSettled = true

      if (timer) {
        clearTimeout(timer)
      }

      document.removeEventListener('securitypolicyviolation', onViolation)

      try {
        instance?.setVisible(false)
        instance?.dispose()
      } catch {
        instance = null
      }

      instance = null

      dismissGuidance()
      document.documentElement.classList.remove(GOOGLE_PICKER_OPEN_CLASS)
      removeCloseControls?.()
      removeCloseControls = null

      if (pickerNodesBeforeOpen) {
        removeLeftoverPickerNodes(pickerNodesBeforeOpen)
      }

      if (!isDisposed) {
        returnFocusToToolsButton()
      }

      resolve(result)
    }

    registerCancel(() => {
      isDisposed = true
      finish({ status: 'canceled' })
    })

    function onViolation(event: Event) {
      const violation = event as Partial<SecurityPolicyViolationEvent>
      const isFrameBlocked = !!violation.violatedDirective?.startsWith(
        'frame-src',
      )
      const isGoogleFrame = !!violation.blockedURI?.includes('google.com')

      if (!isFrameBlocked || !isGoogleFrame) {
        return
      }

      finish(toFailure(
        'blocked',
        'This page does not allow Google\'s file picker',
        'Reload the page and try again.',
      ))
    }

    document.addEventListener('securitypolicyviolation', onViolation)

    function startTimer(milliseconds: number, onElapsed: () => void) {
      if (timer) {
        clearTimeout(timer)
      }

      timer = setTimeout(onElapsed, milliseconds)
    }

    function showGuidance() {
      if (isSettled || isLoaded || isGuidanceShown) {
        return
      }

      isGuidanceShown = true
      showGuidanceMessage(readGuidance(isInstalledApp))
    }

    function dismissGuidance() {
      if (!isGuidanceShown) {
        return
      }

      isGuidanceShown = false
      dismissGuidanceMessage(readGuidance(isInstalledApp))
    }

    let builder: PickerBuilderLike

    try {
      builder = buildPickerViews(picker, fileIds, { hasSharedDrives }).reduce(
        (current, view) => current.addView(view),
        new picker.PickerBuilder(),
      )
    } catch {
      finish(toFailure(
        'failed',
        'Google\'s file picker could not be built',
        'Reload the page and try again.',
      ))

      return
    }

    instance = builder
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .enableFeature(picker.Feature.SUPPORT_DRIVES)
      .setMaxItems(maxItems)
      .setOAuthToken(token.accessToken)
      .setDeveloperKey(token.apiKey)
      .setAppId(token.appId)
      .setOrigin(`${window.location.protocol}//${window.location.host}`)
      .setCallback((response) => {
        if (isSettled) {
          return
        }

        if (response.action === picker.Action.LOADED) {
          isLoaded = true
          dismissGuidance()
          startTimer(
            Math.min(
              GOOGLE_PICKER_IDLE_TIMEOUT_MS,
              Math.max(token.expiresInSeconds, 1) * 1000,
            ),
            () => {
              finish(toFailure(
                'timeout',
                'The Google Drive picker was left open too long',
              ))
            },
          )

          return
        }

        if (response.action === picker.Action.CANCEL) {
          finish({ status: 'canceled' })

          return
        }

        if (
          picker.Action.ERROR !== undefined
          && response.action === picker.Action.ERROR
        ) {
          finish(toFailure(
            'failed',
            'Google Drive could not be opened',
            'Google\'s file picker reported an error. Try again, or '
            + 'reconnect Google Drive on the Connectors page.',
          ))

          return
        }

        if (response.action === picker.Action.PICKED) {
          finish(collectPickedItems(response))
        }
      })
      .build()

    startTimer(GOOGLE_PICKER_LOAD_TIMEOUT_MS, showGuidance)
    pickerNodesBeforeOpen = new Set(listPickerNodes())
    document.documentElement.classList.add(GOOGLE_PICKER_OPEN_CLASS)

    try {
      instance.setVisible(true)
    } catch {
      finish(toFailure(
        'failed',
        'Google\'s file picker could not be opened',
        'Reload the page and try again.',
      ))

      return
    }

    if (isSettled) {
      return
    }

    const removeCloseButton = mountCloseButton(() => {
      finish(
        isLoaded ? { status: 'canceled' } : toGuidanceFailure(isInstalledApp),
      )
    })
    const removeEscapeListener = listenForEscape(() => {
      finish({ status: 'canceled' })
    })

    removeCloseControls = () => {
      removeCloseButton()
      removeEscapeListener()
    }
  })
}

/**
 * Opens Google's Drive Picker for the connected account. Nothing from
 * Google loads until `pick()` is called, and not even then until Besidka's
 * own status route (`GET /api/v1/google/connections`, fetched on every
 * call, never cached) says the Drive connection is active with the picked
 * files capability, so a user who is not connected never sends their
 * address to Google for a script they cannot use. `isCheckingConnection`
 * turns true only when that check takes longer than 300 ms. The access
 * token comes from
 * `POST /api/v1/google/drive/picker-token`, lives only inside this call and
 * is never stored; no Google Identity Services is used. Every failure path
 * returns a value (script blocked or timed out, not connected, needs
 * reauthorization, Picker not configured, a Drive refusal, an idle timeout)
 * so the caller decides what to tell the user. Google's frame sends no
 * `LOADED` callback while it shows its own "Allow cookies" screen (the
 * Storage Access prompt) or "Can't access your Google Account", so the 20 s
 * load timer never closes the Picker: it shows the standard info message
 * (`useInfoMessage`) with the cookie and sign-in steps and leaves the Picker
 * open for the user to close with Besidka's close button, Escape or Google's
 * Cancel. While the Picker is open `<html>` carries `js-google-picker-open`,
 * which lifts the message layer above Google's nodes (see `main.css`). Once
 * `LOADED` arrives the message is dismissed and a close is a plain cancel.
 * Closing with the button before `LOADED` answers the same guidance:
 * `installed-app` in the installed iPhone app, `not-signed-in` in a browser;
 * callers show `installed-app` as information, because the user may only
 * have closed a working picker. Escape and Google's own Cancel stay a cancel.
 * In redirect mode (`readGooglePickerMode`, BES-495) nothing from Google
 * loads here: after the same status check, `pick()` refuses while a reply
 * is streaming (`reply-streaming`), asks
 * `POST /api/v1/google/drive/pick/start` for Google's full-page Picker,
 * with the current chat path and its plain query parameters as the return
 * path, calls `onBeforeRedirect` so the caller can save its draft,
 * navigates the whole page there and answers `redirecting`, which callers
 * ignore. The page that Google returns to finishes the pick
 * (`useGoogleDrivePickReturn`).
 */
export function useGooglePicker() {
  const route = useRoute()
  const isPicking = shallowRef<boolean>(false)
  const isCheckingConnection = shallowRef<boolean>(false)
  let cancelOpenPicker: (() => void) | null = null
  let isScopeDisposed = false

  async function checkConnectionWithIndicator(): Promise<
    DriveConnectionCheck
  > {
    const indicatorTimer = setTimeout(() => {
      isCheckingConnection.value = true
    }, GOOGLE_PICKER_STATUS_INDICATOR_DELAY_MS)

    try {
      return await checkDriveConnection()
    } finally {
      clearTimeout(indicatorTimer)
      isCheckingConnection.value = false
    }
  }

  async function redirectToPicker(
    maxItems: number,
    fileIds: readonly string[],
    onBeforeRedirect: (() => void) | undefined,
  ): Promise<GooglePickerResult> {
    const returnTo = buildGoogleDrivePickReturnPath(route.path, route.query)

    if (!isGoogleDrivePickReturnPath(returnTo)) {
      return toFailure(
        'failed',
        'Google Drive could not be opened',
        'Open a chat, then pick from Google Drive.',
      )
    }

    const started = await startRedirectPick(returnTo, maxItems, fileIds)

    if (typeof started !== 'string') {
      return started
    }

    if (isScopeDisposed) {
      return { status: 'canceled' }
    }

    onBeforeRedirect?.()
    await navigateTo(started, { external: true })

    return { status: 'redirecting' }
  }

  async function pick(
    options: GooglePickOptions = {},
  ): Promise<GooglePickerResult> {
    if (isPicking.value || isScopeDisposed) {
      return { status: 'canceled' }
    }

    const mode = readGooglePickerMode()

    if (mode === 'redirect' && options.isReplyStreaming) {
      return toFailure('reply-streaming', GOOGLE_PICKER_REPLY_STREAMING_MESSAGE)
    }

    isPicking.value = true

    try {
      const connection = await checkConnectionWithIndicator()

      if (connection.failure || isScopeDisposed) {
        return connection.failure ?? { status: 'canceled' }
      }

      const maxItems = Math.min(
        options.maxItems ?? GOOGLE_DRIVE_PICK_MAX,
        GOOGLE_DRIVE_PICK_MAX,
      )
      const fileIds = (options.fileIds ?? []).filter(isDriveFileId)

      if (mode === 'redirect') {
        return await redirectToPicker(
          maxItems,
          fileIds,
          options.onBeforeRedirect,
        )
      }

      try {
        await loadPickerLibrary()
      } catch (exception) {
        const isTimeout = exception instanceof Error
          && exception.message === 'script-timeout'

        return toFailure(
          isTimeout ? 'timeout' : 'script-blocked',
          'Google\'s file picker could not be loaded',
          'Check your connection and that no blocker stops scripts from '
          + 'apis.google.com.',
        )
      }

      const token = await fetchPickerToken()

      if (isScopeDisposed) {
        return { status: 'canceled' }
      }

      if (!isPickerToken(token)) {
        return token
      }

      return await showPicker(
        token,
        maxItems,
        fileIds,
        connection.hasSharedDrives,
        (cancel) => {
          cancelOpenPicker = cancel
        },
      )
    } finally {
      cancelOpenPicker = null
      isPicking.value = false
    }
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      isScopeDisposed = true
      cancelOpenPicker?.()
      cancelOpenPicker = null
    })
  }

  return { isPicking, isCheckingConnection, pick }
}
