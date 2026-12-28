<template>
  <div
    class="relative size-full min-h-0"
    data-testid="artifact-frame"
    :data-status="status"
  >
    <div
      ref="host"
      class="absolute inset-0"
      :class="{ 'opacity-0': !isShowingContent }"
      :aria-hidden="isShowingContent ? undefined : 'true'"
    />
    <div
      ref="diagramTheme"
      class="pele-theme hidden"
      aria-hidden="true"
    />
    <div
      v-if="isLoading"
      class="absolute inset-0 flex flex-col gap-3 p-4"
      aria-busy="true"
      data-testid="artifact-frame-loading"
    >
      <span class="sr-only">Loading preview</span>
      <span class="skeleton skeleton--default block h-6 w-1/2" />
      <span class="skeleton skeleton--default block h-4 w-3/4" />
      <span class="skeleton skeleton--default block min-h-0 w-full flex-1" />
    </div>
    <div
      v-else-if="status === 'error'"
      class="absolute inset-0 grid place-items-center p-4"
    >
      <div
        class="alert alert-error alert-soft items-start"
        role="alert"
        data-testid="artifact-frame-error"
      >
        <Icon
          name="lucide:circle-alert"
          size="18"
          class="shrink-0"
        />
        <div class="grow">
          <p class="font-medium">
            {{ errorCopy.title }}
          </p>
          <p class="text-sm">
            {{ errorCopy.description }}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          data-testid="artifact-frame-retry"
          @click="mountFrame"
        >
          Retry
        </button>
      </div>
    </div>
    <div
      v-if="pendingCopy"
      class="absolute inset-x-2 top-2 z-10 flex justify-center"
    >
      <div
        class="alert alert-horizontal w-auto max-w-full gap-2 py-2 pr-2 pl-3 shadow-lg"
        role="alert"
        data-testid="artifact-copy-fallback"
      >
        <Icon
          name="lucide:clipboard"
          size="16"
          class="shrink-0"
        />
        <div class="min-w-0 grow">
          <p class="text-sm">
            Copy from the artifact?
          </p>
          <p
            class="truncate font-mono text-xs text-base-content/70"
            data-testid="artifact-copy-fallback-preview"
          >
            {{ pendingCopyPreview }}
          </p>
          <p
            class="text-xs text-base-content/60"
            data-testid="artifact-copy-fallback-length"
          >
            {{ pendingCopyLength }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <button
            ref="copyFallbackButton"
            type="button"
            class="btn btn-sm btn-primary"
            data-testid="artifact-copy-fallback-copy"
            @click="onConfirmCopyClick"
          >
            Copy
          </button>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-circle"
            aria-label="Dismiss"
            data-testid="artifact-copy-fallback-dismiss"
            @click="dismissPendingCopy"
          >
            <Icon
              name="lucide:x"
              size="16"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </div>
    <div
      v-if="pendingExport"
      class="absolute inset-x-2 top-2 z-10 flex justify-center"
    >
      <div
        class="alert alert-horizontal w-auto max-w-full gap-2 py-2 pr-2 pl-3 shadow-lg"
        role="alert"
        data-testid="artifact-export-fallback"
      >
        <Icon
          :name="pendingExport.action.startsWith('copy-')
            ? 'lucide:clipboard'
            : 'lucide:download'"
          size="16"
          class="shrink-0"
        />
        <p class="min-w-0 grow text-sm">
          {{ pendingExport.label }} from the artifact?
        </p>
        <div class="flex shrink-0 items-center gap-1">
          <button
            ref="exportFallbackButton"
            type="button"
            class="btn btn-sm btn-primary"
            data-testid="artifact-export-fallback-confirm"
            @click="onConfirmExportClick"
          >
            {{ pendingExport.action.startsWith('copy-') ? 'Copy' : 'Download' }}
          </button>
          <button
            type="button"
            class="btn btn-sm btn-ghost btn-circle"
            aria-label="Dismiss"
            data-testid="artifact-export-fallback-dismiss"
            @click="dismissPendingExport"
          >
            <Icon
              name="lucide:x"
              size="16"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </div>
    <LazyChatArtifactBridgeConfirm
      v-if="bridgePending"
      :pending="bridgePending"
      @allow="bridge.allow"
      @cancel="bridge.cancel"
    />
    <LazyProseMermaidViewer
      v-if="isViewerOpen"
      v-model:open="isViewerOpen"
      :source="viewerSource"
    />
  </div>
</template>

<script setup lang="ts">
import {
  PROTOCOL_VERSION,
  RUNTIME_DOCUMENT_PATH,
  createHostConnection,
} from '@besidka/artifacts-protocol'
import type {
  ArtifactPayload,
  DisplayMode,
  HostConnection,
  HostContext,
  HostStorageHandlers,
  InitializeParams,
  LogMessageParams,
  OpenLinkParams,
  RenderedParams,
  Theme,
  ThemeColors,
  ToolResultContent,
  UnexpectedNavigationDetails,
} from '@besidka/artifacts-protocol'
import { log } from 'evlog/client'
import {
  GOOGLE_PICKER_FRAME_SOURCES,
  isGooglePickerPagePath,
} from '#shared/utils/google-drive'
import type {
  ArtifactPanelSource,
  ArtifactRuntimeMessage,
} from '~/composables/artifacts'
import type {
  ArtifactStorageMode,
  ArtifactStorageSession,
  ArtifactStorageState,
} from '~/composables/artifact-storage'
import {
  createArtifactStorageSession,
  resolveArtifactStorageMode,
} from '~/composables/artifact-storage'
import {
  resolveArtifactBridgeEnabled,
  useArtifactBridge,
} from '~/composables/artifact-bridge'

type FrameStatus = 'loading' | 'ready' | 'error'

type FrameErrorKind = 'timeout' | 'navigation'

const props = defineProps<{
  title: string
  result: ToolResultContent | null
  partial: ArtifactPayload | null
  artifactId?: string | null
  version?: number | null
  source?: ArtifactPanelSource
  /** Of the share inside an organization that shows the artifact. */
  shareSlug?: string
  displayModeOverride?: DisplayMode | null
  telemetryOff?: boolean
}>()

const emit = defineEmits<{
  'ready': []
  'runtime-message': [message: ArtifactRuntimeMessage]
  'storage-change': [state: ArtifactStorageState]
}>()

const LOAD_TIMEOUT_MS = 10_000
const RENDER_TIMEOUT_MS = 20_000
const COPY_PREVIEW_MAX_LENGTH = 80
const COPY_KEYBOARD_GUARD_MS = 500
const PARTIAL_THROTTLE_MS = 250
const LINK_ACTION = 'Open link'

const ERROR_COPY: Record<FrameErrorKind, {
  title: string
  description: string
}> = {
  timeout: {
    title: 'The preview did not load',
    description: 'The artifact runtime took too long to start.',
  },
  navigation: {
    title: 'The preview was stopped',
    description: 'The artifact tried to leave its sandbox, so Besidka '
      + 'removed it.',
  },
}

const nuxtApp = useNuxtApp()
const colorMode = useColorMode()
const { loggedIn } = useAuth()
const legalConsent = useLegalConsent()
const storageFeature = useFeature('artifacts.storage')
const bridgeFeature = useFeature('artifacts.llm-bridge')
const { isFullWidth } = useSidePanel()
const layout = useSidePanelLayout()
const runtimeOrigin = String(useRuntimeConfig().public.artifactsOrigin ?? '')
  .replace(/\/+$/, '')
const googlePickerApiKey = String(
  useRuntimeConfig().public.googlePickerApiKey ?? '',
)
const googleDriveFeature = useFeature('google.drive')

const host = useTemplateRef<HTMLDivElement>('host')
const status = shallowRef<FrameStatus>('loading')
const errorKind = shallowRef<FrameErrorKind>('timeout')
const reportsRendered = shallowRef<boolean>(false)
const isRendered = shallowRef<boolean>(false)

let frame: HTMLIFrameElement | null = null
let connection: HostConnection | null = null
let loadTimer: ReturnType<typeof setTimeout> | null = null
let renderTimer: ReturnType<typeof setTimeout> | null = null
let partialTimer: ReturnType<typeof setTimeout> | null = null
let lastPartialAt = 0
let mountedAt = 0
let openLogged = false
let runtimeErrorLogged = false
let lastSentResult: ToolResultContent | null = null
let pendingCopyShownAt = 0
let storageMode: ArtifactStorageMode = 'memory'
let storageSession: ArtifactStorageSession | null = null
let storageArtifactId: string | null = null
let bridgeEnabled = false

const theme = computed<Theme>(() => {
  return colorMode.value === 'dark' ? 'dark' : 'light'
})

const { colorTheme } = useColorTheme()
const colors = computed<ThemeColors | null>(() => {
  return colorTheme.value && { ...colorTheme.value }
})

const displayMode = computed<DisplayMode>(() => {
  if (props.displayModeOverride) {
    return props.displayModeOverride
  }

  if (layout.value === 'sheet') {
    return 'fullscreen'
  }

  return layout.value === 'docked' && isFullWidth.value
    ? 'fullscreen'
    : 'panel'
})

const hasContent = computed<boolean>(() => {
  return !!props.result || !!props.partial
})

const isAwaitingRender = computed<boolean>(() => {
  return status.value === 'ready'
    && hasContent.value
    && reportsRendered.value
    && !isRendered.value
})

/**
 * Until then the frame is transparent and not `visibility: hidden` (nor
 * `pointer-events: none`): Safari on iOS decides whether a frame scrolls when
 * the frame lays out, and one that was hidden then never scrolls (BES-716).
 */
const isShowingContent = computed<boolean>(() => {
  return status.value === 'ready'
    && hasContent.value
    && !isAwaitingRender.value
})

const isLoading = computed<boolean>(() => {
  return status.value === 'loading'
    || (status.value === 'ready' && !hasContent.value)
    || isAwaitingRender.value
})

const {
  handlers: hostActionHandlers,
  pendingCopy,
  isViewerOpen,
  viewerSource,
  confirmPendingCopy,
  dismissPendingCopy,
  pendingExport,
  confirmPendingExport,
  dismissPendingExport,
} = useArtifactHostActions({
  layout,
  displayMode,
  diagramThemeElement: () => diagramTheme.value,
})

const diagramTheme = useTemplateRef<HTMLElement>('diagramTheme')
const exportFallbackButton = useTemplateRef<HTMLButtonElement>(
  'exportFallbackButton',
)

const copyFallbackButton = useTemplateRef<HTMLButtonElement>(
  'copyFallbackButton',
)

const pendingCopyPreview = computed<string>(() => {
  const firstLine = pendingCopy.value?.text.split('\n')[0] ?? ''
  const characters = [...firstLine]

  return characters.length > COPY_PREVIEW_MAX_LENGTH
    ? `${characters.slice(0, COPY_PREVIEW_MAX_LENGTH - 1).join('')}…`
    : firstLine
})

const pendingCopyLength = computed<string>(() => {
  const length = [...pendingCopy.value?.text ?? ''].length

  return length === 1 ? '1 character' : `${length} characters`
})

const errorCopy = computed(() => {
  return ERROR_COPY[errorKind.value]
})

const desiredBridgeEnabled = computed<boolean>(() => {
  return resolveArtifactBridgeEnabled({
    loggedIn: loggedIn.value,
    featureActive: bridgeFeature.value.active,
    source: props.source ?? 'owner',
    artifactId: props.artifactId,
  })
})

const bridge = useArtifactBridge({
  artifactId: () => storageArtifactId,
  title: () => props.title,
  source: () => props.source ?? 'owner',
  query: () => {
    return getArtifactViewerQuery(props.source ?? 'owner', props.shareSlug)
  },
})

const bridgePending = bridge.pending

const storageInput = computed(() => {
  return {
    loggedIn: loggedIn.value,
    featureActive: storageFeature.value.active,
    source: props.source ?? 'owner',
    artifactId: props.artifactId,
  }
})

const canStoreProgress = computed<boolean>(() => {
  return canArtifactStoreProgress(storageInput.value)
})

const desiredStorageMode = computed<ArtifactStorageMode>(() => {
  return resolveArtifactStorageMode({
    ...storageInput.value,
    consented: legalConsent.isCurrent.value
      && legalConsent.isArtifactConsentGranted('storage'),
  })
})

function toPlainPayload(payload: ArtifactPayload): ArtifactPayload {
  return {
    kind: payload.kind,
    title: payload.title,
    content: payload.content,
  }
}

function toPlainResult(result: ToolResultContent): ToolResultContent {
  return {
    ...toPlainPayload(result),
    ...(result.artifactId ? { artifactId: result.artifactId } : {}),
    ...(result.version ? { version: result.version } : {}),
  }
}

function isSameResult(
  left: ToolResultContent | null,
  right: ToolResultContent,
): boolean {
  return !!left
    && left.artifactId === right.artifactId
    && left.version === right.version
    && left.kind === right.kind
    && left.title === right.title
    && left.content === right.content
}

function hasSameRenderedContent(
  left: ToolResultContent | null,
  right: ToolResultContent,
): boolean {
  return !!left
    && left.kind === right.kind
    && left.content === right.content
}

function sendResult(result: ToolResultContent) {
  if (!connection || isSameResult(lastSentResult, result)) {
    return
  }

  lastSentResult = toPlainResult(result)
  isRendered.value = false
  connection.sendToolResult(lastSentResult)
}

function getHostContext(): HostContext {
  return {
    theme: theme.value,
    colors: colors.value,
    displayMode: displayMode.value,
    locale: navigator.language || 'en',
    capabilities: {
      storage: storageMode === 'memory' ? 'memory' : 'persistent',
      complete: bridgeEnabled,
    },
  }
}

function clearTimers() {
  if (loadTimer) {
    clearTimeout(loadTimer)
  }

  if (partialTimer) {
    clearTimeout(partialTimer)
  }

  if (renderTimer) {
    clearTimeout(renderTimer)
  }

  loadTimer = null
  partialTimer = null
  renderTimer = null
}

function teardown() {
  dismissPendingCopy()
  dismissPendingExport()
  bridge.dispose()
  clearTimers()
  connection?.destroy()
  frame?.remove()
  connection = null
  frame = null
  lastSentResult = null
  reportsRendered.value = false
  isRendered.value = false
}

function getArtifactTelemetry() {
  return {
    kind: props.result?.kind ?? props.partial?.kind ?? null,
    protocolVersion: PROTOCOL_VERSION,
    source: props.source ?? 'owner',
  }
}

function logRuntimeError(reason: string) {
  if (runtimeErrorLogged || props.telemetryOff) {
    return
  }

  runtimeErrorLogged = true
  log.warn({
    action: 'artifact_runtime_error',
    attributes: {
      artifacts: {
        clientEvent: 'runtime-error',
        reason,
        ...getArtifactTelemetry(),
      },
    },
  })
}

function fail(kind: FrameErrorKind) {
  teardown()
  errorKind.value = kind
  status.value = 'error'

  if (kind === 'timeout') {
    logRuntimeError('timeout')
  }
}

function onReady() {
  if (loadTimer) {
    clearTimeout(loadTimer)
  }

  loadTimer = null
  status.value = 'ready'
  emit('ready')

  if (openLogged || props.telemetryOff) {
    return
  }

  openLogged = true
  log.info({
    action: 'artifact_open',
    attributes: {
      artifacts: {
        clientEvent: 'open',
        initMs: Date.now() - mountedAt,
        ...getArtifactTelemetry(),
      },
    },
  })
}

function onInitialized(params: InitializeParams) {
  reportsRendered.value = params.appCapabilities.rendered === true
}

function onRendered(params: RenderedParams) {
  if (params.partial && lastSentResult) {
    return
  }

  isRendered.value = true
}

function onMessage(params: LogMessageParams) {
  if (params.level === 'error' && !params.data.code) {
    logRuntimeError('script-error')
  }

  emit('runtime-message', {
    level: params.level,
    message: params.data.message,
    stack: params.data.stack,
    code: params.data.code,
    limit: params.data.limit,
    found: params.data.found,
  })
}

async function onOpenLink({ url }: OpenLinkParams) {
  const result = await nuxtApp.runWithContext(() => {
    return useConfirm({
      text: 'Open this link?',
      subtitle: url,
      actions: [LINK_ACTION],
      labelDecline: 'Cancel',
    })
  })

  if (result?.label !== LINK_ACTION) {
    return
  }

  window.open(url, '_blank', 'noopener,noreferrer')
}

function onUnexpectedNavigation(details: UnexpectedNavigationDetails) {
  frame = null
  connection = null
  fail('navigation')
  log.warn({
    action: 'artifact-frame-navigation',
    attributes: {
      artifacts: {
        runtimeNavigation: true,
        artifactId: props.artifactId ?? null,
        version: props.version ?? null,
        loadCount: details.loadCount,
      },
    },
  })
}

function sendCurrentContent() {
  if (!connection) {
    return
  }

  if (props.result) {
    sendResult(props.result)

    return
  }

  if (props.partial) {
    lastPartialAt = Date.now()
    connection.sendToolInputPartial(toPlainPayload(props.partial))
  }
}

function createStorageHandlers(): HostStorageHandlers | undefined {
  storageMode = desiredStorageMode.value
  storageArtifactId = props.artifactId ?? null
  storageSession = null

  if (storageMode !== 'persistent') {
    emit('storage-change', { persistent: false, keys: 0, bytes: 0 })
  }

  if (storageMode === 'memory') {
    return undefined
  }

  const session = createArtifactStorageSession({
    artifactId: storageMode === 'persistent' ? storageArtifactId : null,
    query: getArtifactViewerQuery(props.source ?? 'owner', props.shareSlug),
    onChange: (state) => {
      if (session === storageSession) {
        emit('storage-change', state)
      }
    },
    onSuperseded: () => {
      if (session === storageSession && frame) {
        mountFrame()
      }
    },
  })

  storageSession = session
  session.ready().catch(() => {})

  return session.handlers
}

/**
 * Whether the running frame can go on as it is. A draft can: it takes the id
 * of the artifact and starts saving in place, so the viewer keeps everything
 * they entered.
 */
function canKeepDraftFrame(artifactId: string | null): boolean {
  return storageMode === 'draft'
    && desiredStorageMode.value !== 'memory'
    && desiredBridgeEnabled.value === bridgeEnabled
    && (storageArtifactId === null || storageArtifactId === artifactId)
}

async function persistDraft(artifactId: string) {
  const session = storageSession

  storageMode = 'persistent'

  try {
    await session?.persist(artifactId)
  } catch {
    if (session !== storageSession) {
      return
    }

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        'Could not save your progress',
        'Besidka tries again when you change something in the artifact.',
      )
    })
  }
}

function mountFrame() {
  const container = host.value

  if (!container) {
    return
  }

  teardown()
  status.value = 'loading'
  mountedAt = Date.now()
  ensureArtifactFramePolicy(
    runtimeOrigin,
    isGooglePickerPagePath(window.location.pathname)
    && googlePickerApiKey
    && googleDriveFeature.value.active
      ? GOOGLE_PICKER_FRAME_SOURCES
      : [],
  )

  const storage = createStorageHandlers()

  bridgeEnabled = desiredBridgeEnabled.value

  const element = document.createElement('iframe')

  element.src = `${runtimeOrigin}${RUNTIME_DOCUMENT_PATH}`
  element.setAttribute('sandbox', 'allow-scripts')
  element.setAttribute('referrerpolicy', 'no-referrer')
  element.setAttribute('allow', '')
  element.setAttribute('data-testid', 'artifact-frame-iframe')
  element.title = `${props.title} preview`
  element.className = 'js-artifact-frame block size-full border-0'

  connection = createHostConnection(element, {
    getHostContext,
    onInitialized,
    onReady,
    onRendered,
    onMessage,
    onOpenLink,
    onUnexpectedNavigation,
    ...hostActionHandlers,
    ...(storage ? { storage } : {}),
    ...(bridgeEnabled ? { complete: bridge.complete } : {}),
  }, {
    hasUserActivation: () => {
      return navigator.userActivation?.isActive === true
        && document.activeElement === element
    },
  })
  frame = element
  container.appendChild(element)
  sendCurrentContent()
  loadTimer = setTimeout(() => {
    loadTimer = null

    if (status.value === 'loading') {
      fail('timeout')
    }
  }, LOAD_TIMEOUT_MS)
}

function flushPartial() {
  partialTimer = null

  if (!connection || !props.partial || props.result) {
    return
  }

  lastPartialAt = Date.now()
  connection.sendToolInputPartial(toPlainPayload(props.partial))
}

function schedulePartial() {
  if (partialTimer) {
    return
  }

  const elapsed = Date.now() - lastPartialAt

  if (elapsed >= PARTIAL_THROTTLE_MS) {
    flushPartial()

    return
  }

  partialTimer = setTimeout(flushPartial, PARTIAL_THROTTLE_MS - elapsed)
}

watch(() => props.artifactId, (_artifactId, previousArtifactId) => {
  if (!previousArtifactId) {
    return
  }

  openLogged = false
  runtimeErrorLogged = false
})

watch(() => props.result, (result) => {
  if (result && isSameResult(lastSentResult, result)) {
    return
  }

  dismissPendingCopy()
  dismissPendingExport()

  if (result && !connection && status.value === 'error') {
    mountFrame()

    return
  }

  if (!result || !connection) {
    return
  }

  if (lastSentResult && !hasSameRenderedContent(lastSentResult, result)) {
    mountFrame()

    return
  }

  if (lastSentResult) {
    lastSentResult = toPlainResult(result)

    return
  }

  if (partialTimer) {
    clearTimeout(partialTimer)
    partialTimer = null
  }

  sendResult(result)
})

watch(() => props.partial, (partial) => {
  if (!partial || props.result) {
    return
  }

  schedulePartial()
})

watch([
  desiredStorageMode,
  desiredBridgeEnabled,
  () => props.artifactId ?? null,
], ([mode, bridgeAllowed, artifactId]) => {
  if (!frame) {
    return
  }

  if (canKeepDraftFrame(artifactId)) {
    storageArtifactId = artifactId

    if (mode === 'persistent' && artifactId) {
      persistDraft(artifactId)
    }

    return
  }

  const usesArtifactId = mode !== 'memory' || bridgeAllowed

  if (
    mode !== storageMode
    || bridgeAllowed !== bridgeEnabled
    || (usesArtifactId && artifactId !== storageArtifactId)
  ) {
    mountFrame()
  }
})

watch(isAwaitingRender, (isAwaiting) => {
  if (renderTimer) {
    clearTimeout(renderTimer)
    renderTimer = null
  }

  if (!isAwaiting) {
    return
  }

  renderTimer = setTimeout(() => {
    renderTimer = null

    if (isAwaitingRender.value) {
      fail('timeout')
    }
  }, RENDER_TIMEOUT_MS)
})

watch(theme, (value) => {
  connection?.setHostContext({ theme: value })
})

watch(colors, (value) => {
  connection?.setHostContext({ colors: value })
})

watch(displayMode, (value) => {
  connection?.setHostContext({ displayMode: value })
})

function onConfirmCopyClick(event: MouseEvent) {
  const isKeyboardClick = event.detail === 0
  const elapsed = Date.now() - pendingCopyShownAt

  if (isKeyboardClick && elapsed < COPY_KEYBOARD_GUARD_MS) {
    return
  }

  confirmPendingCopy()
}

let pendingExportShownAt = 0

function onConfirmExportClick(event: MouseEvent) {
  const isKeyboardClick = event.detail === 0
  const elapsed = Date.now() - pendingExportShownAt

  if (isKeyboardClick && elapsed < COPY_KEYBOARD_GUARD_MS) {
    return
  }

  confirmPendingExport()
}

watch(pendingExport, async (pending) => {
  if (!pending) {
    return
  }

  pendingExportShownAt = Date.now()

  const isFrameFocused = !!frame && document.activeElement === frame

  await nextTick()

  if (isFrameFocused) {
    exportFallbackButton.value?.focus()
  }
})

watch(pendingCopy, async (pending) => {
  if (!pending) {
    return
  }

  pendingCopyShownAt = Date.now()

  const isFrameFocused = !!frame && document.activeElement === frame

  await nextTick()

  if (isFrameFocused) {
    copyFallbackButton.value?.focus()
  }
})

watch(() => props.title, (title) => {
  if (frame) {
    frame.title = `${title} preview`
  }
})

/**
 * The frame starts after the consent is known, so an artifact with saved
 * progress is not started twice, first without it and then with it.
 */
onMounted(async () => {
  if (canStoreProgress.value) {
    await legalConsent.load()
  }

  mountFrame()
})

watch(canStoreProgress, async (canStore) => {
  if (canStore) {
    await legalConsent.load()
  }
})

onBeforeUnmount(teardown)
</script>
