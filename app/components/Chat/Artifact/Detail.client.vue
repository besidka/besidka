<template>
  <div
    v-if="state"
    class="flex h-full min-h-96 flex-col gap-3 pt-3"
    data-testid="artifact-detail"
    :data-source="state.source"
  >
    <section
      v-if="isShared"
      class="alert alert-soft shrink-0 items-start text-sm"
      aria-label="About this artifact"
      data-testid="artifact-shared-banner"
    >
      <Icon
        name="lucide:sparkles"
        size="16"
        class="mt-0.5 shrink-0"
      />
      <div class="min-w-0 grow">
        <p>{{ SHARED_BANNER_TEXT }}</p>
        <p class="text-base-content/70">
          {{ SHARED_BANNER_WARNING }}
        </p>
      </div>
      <LazyChatArtifactReportButton
        v-if="state.shareSlug && state.artifactId"
        :share-slug="state.shareSlug"
        :artifact-id="state.artifactId"
        :title="displayTitle"
        :version="selectedVersion"
      />
    </section>
    <div class="flex shrink-0 flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Artifact view"
        class="tabs tabs-box tabs-sm"
        @keydown.right.prevent="selectTab('code')"
        @keydown.left.prevent="selectTab('preview')"
      >
        <button
          :id="previewTabId"
          type="button"
          role="tab"
          class="tab"
          :class="{ 'tab-active': activeTab === 'preview' }"
          :aria-selected="activeTab === 'preview'"
          :aria-controls="previewPanelId"
          :tabindex="activeTab === 'preview' ? 0 : -1"
          data-testid="artifact-tab-preview"
          @click="selectTab('preview')"
        >
          Preview
        </button>
        <button
          :id="codeTabId"
          type="button"
          role="tab"
          class="tab"
          :class="{ 'tab-active': activeTab === 'code' }"
          :aria-selected="activeTab === 'code'"
          :aria-controls="codePanelId"
          :tabindex="activeTab === 'code' ? 0 : -1"
          data-testid="artifact-tab-code"
          @click="selectTab('code')"
        >
          Code
        </button>
      </div>
      <span class="grow" />
      <div
        v-if="isMermaidCodeTab"
        ref="diagramTheme"
        class="pele-theme flex items-center gap-1"
        data-testid="artifact-mermaid-actions"
      >
        <UiButton
          mode="default"
          ghost
          icon-name="lucide:maximize"
          :icon-size="14"
          size="xs"
          text="Fullscreen"
          icon-only-phone
          :disabled="!mermaidMenuInput.svg"
          data-testid="artifact-mermaid-fullscreen"
          @click="isMermaidViewerOpen = true"
        />
        <ProseMermaidActionMenu
          label="Download"
          icon="lucide:download"
          test-id="artifact-mermaid-download"
          :actions="MERMAID_DOWNLOAD_ACTIONS"
          :input="mermaidMenuInput"
        />
        <ProseMermaidActionMenu
          label="Copy"
          icon="lucide:copy"
          test-id="artifact-mermaid-copy"
          :actions="MERMAID_COPY_ACTIONS"
          :input="mermaidMenuInput"
        />
      </div>
      <div class="ml-auto flex items-center gap-2">
        <button
          v-if="!isStreaming && newerVersion"
          type="button"
          class="btn btn-sm btn-soft btn-primary"
          data-testid="artifact-newer-version"
          @click="onShowNewerVersion"
        >
          v{{ newerVersion }} is available, show
        </button>
        <span
          v-if="isStreaming"
          class="text-xs text-base-content/60"
          data-testid="artifact-streaming"
        >
          Writing…
        </span>
        <select
          v-else-if="versionOptions.length"
          class="select select-sm w-auto"
          aria-label="Version"
          data-testid="artifact-version-select"
          :value="selectedVersion ?? undefined"
          :disabled="versionOptions.length < 2"
          @change="onVersionChange"
        >
          <option
            v-for="version in versionOptions"
            :key="version"
            :value="version"
          >
            {{ getVersionLabel(version) }}
          </option>
        </select>
        <details
          ref="actionsMenu"
          class="dropdown dropdown-end"
          :class="isFlippedUp ? 'dropdown-top' : 'dropdown-bottom'"
          @toggle="onActionsMenuToggle"
        >
          <summary
            v-tooltip="'Artifact actions'"
            class="btn btn-sm btn-ghost btn-circle hitslop"
            aria-label="Artifact actions"
            data-testid="artifact-actions"
          >
            <Icon
              name="lucide:ellipsis"
              size="18"
            />
          </summary>
          <div
            class="dropdown-content z-50 w-56"
            :class="isFlippedUp ? 'pb-2' : 'pt-2'"
            data-testid="artifact-actions-menu"
          >
            <div class="rounded-box bg-base-100 shadow-lg">
              <ul class="menu menu-sm menu-touch w-full rounded-box p-1">
                <li>
                  <button
                    type="button"
                    :disabled="!sourceText"
                    data-testid="artifact-action-copy"
                    @click="onCopyCode"
                  >
                    <Icon
                      name="lucide:copy"
                      size="14"
                    />
                    Copy code
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    :disabled="!content"
                    data-testid="artifact-action-download-source"
                    @click="onDownloadSource"
                  >
                    <Icon
                      name="lucide:download"
                      size="14"
                    />
                    Download source
                  </button>
                </li>
                <li v-if="canDownloadHtml">
                  <button
                    type="button"
                    :disabled="!content"
                    data-testid="artifact-action-download-html"
                    @click="onDownloadHtml"
                  >
                    <Icon
                      name="lucide:file-code"
                      size="14"
                    />
                    Download as HTML
                  </button>
                </li>
                <li v-if="canShare">
                  <button
                    type="button"
                    data-testid="artifact-action-share"
                    @click="onOpenShare"
                  >
                    <Icon
                      name="lucide:link"
                      size="14"
                    />
                    Share link
                  </button>
                </li>
                <li v-if="canShareInside">
                  <button
                    type="button"
                    data-testid="artifact-action-share-inside"
                    @click="onOpenShareInside"
                  >
                    <Icon
                      name="lucide:users"
                      size="14"
                    />
                    Share in {{ organization?.name }}
                  </button>
                </li>
                <li v-if="canOfferStorage">
                  <button
                    type="button"
                    data-testid="artifact-action-save-progress"
                    @click="onOfferStorage"
                  >
                    <Icon
                      name="lucide:save"
                      size="14"
                    />
                    Save progress
                  </button>
                </li>
                <li v-if="canResetStorage">
                  <button
                    type="button"
                    data-testid="artifact-action-reset-storage"
                    @click="onResetStorage"
                  >
                    <Icon
                      name="lucide:rotate-ccw"
                      size="14"
                    />
                    Reset saved progress
                  </button>
                </li>
                <li v-if="layout === 'docked'">
                  <button
                    type="button"
                    data-testid="artifact-action-full-width"
                    @click="onToggleFullWidth"
                  >
                    <Icon
                      :name="isFullWidth
                        ? 'lucide:minimize-2'
                        : 'lucide:maximize-2'"
                      size="14"
                    />
                    {{ isFullWidth ? 'Exit full width' : 'Full width' }}
                  </button>
                </li>
                <li
                  v-if="canDeleteVersion"
                  class="mt-1 border-t border-base-300 pt-1"
                >
                  <UiCountdownMenuButton
                    :key="`${state.artifactId}:${selectedVersion}`"
                    ref="deleteVersionButton"
                    :text="`Delete version ${selectedVersion}`"
                    :action-text="`Deleting version ${selectedVersion}`"
                    :disabled="isDeleting"
                    data-testid="artifact-action-delete-version"
                    @start="deleteArtifactButton?.reset()"
                    @announce="deleteAnnouncement = $event"
                    @confirm="onDeleteVersion"
                  />
                </li>
                <li
                  v-if="canDelete"
                  :class="{
                    'mt-1 border-t border-base-300 pt-1': !canDeleteVersion,
                  }"
                >
                  <UiCountdownMenuButton
                    :key="state.artifactId ?? ''"
                    ref="deleteArtifactButton"
                    text="Delete artifact"
                    action-text="Deleting the artifact with all versions"
                    :disabled="isDeleting"
                    data-testid="artifact-action-delete"
                    @start="deleteVersionButton?.reset()"
                    @announce="deleteAnnouncement = $event"
                    @confirm="onDeleteArtifact"
                  />
                </li>
              </ul>
            </div>
            <span
              class="sr-only"
              aria-live="assertive"
              role="status"
            >
              {{ deleteAnnouncement }}
            </span>
          </div>
        </details>
      </div>
    </div>
    <section
      v-if="isStorageOfferVisible"
      class="alert alert-soft shrink-0 text-sm"
      aria-label="Save progress"
      data-testid="artifact-storage-offer"
    >
      <Icon
        name="lucide:save"
        size="16"
        class="shrink-0"
      />
      <p class="min-w-0 grow">
        What you enter here is not saved yet.
      </p>
      <div class="flex shrink-0 items-center gap-3">
        <button
          type="button"
          class="btn btn-sm hitslop"
          data-testid="artifact-storage-offer-accept"
          @click="onOfferStorage"
        >
          Save progress
        </button>
        <button
          type="button"
          class="btn btn-sm btn-ghost btn-circle hitslop"
          aria-label="Not now"
          data-testid="artifact-storage-offer-dismiss"
          @click="isStorageOfferDismissed = true"
        >
          <Icon
            name="lucide:x"
            size="16"
            aria-hidden="true"
          />
        </button>
      </div>
    </section>
    <div
      v-if="runtimeError"
      class="alert alert-error alert-soft shrink-0 items-start"
      role="alert"
      data-testid="artifact-runtime-error"
    >
      <Icon
        name="lucide:bug"
        size="18"
        class="shrink-0"
      />
      <div class="min-w-0 grow">
        <p class="font-medium">
          The artifact reported an error
        </p>
        <p class="text-sm break-words">
          {{ runtimeError.message }}
        </p>
        <details
          v-if="runtimeError.stack"
          class="mt-1 text-xs"
        >
          <summary class="cursor-pointer">
            Details
          </summary>
          <pre class="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words">{{ runtimeError.stack }}</pre>
        </details>
        <div
          v-if="isOwner && fixOrigin === 'none'"
          class="mt-3 flex flex-col items-start gap-2"
        >
          <p
            class="text-sm text-base-content/70"
            data-testid="artifact-fix-no-chat"
          >
            {{ noOriginChatText }}
          </p>
          <button
            type="button"
            class="btn btn-sm"
            data-testid="artifact-start-new-chat"
            @click="onStartNewChat"
          >
            Start a new chat with this artifact
          </button>
        </div>
      </div>
      <button
        v-if="isOwner && fixOrigin !== 'none'"
        type="button"
        class="btn btn-sm"
        :disabled="fixOrigin === 'unknown'"
        data-testid="artifact-ask-to-fix"
        @click="onAskToFix"
      >
        Ask to fix
      </button>
    </div>
    <div class="relative min-h-0 flex-1 overflow-hidden rounded-box border border-base-300 bg-base-100">
      <div
        v-if="streamError"
        class="absolute inset-0 z-20 grid place-items-center bg-base-100 p-4"
      >
        <div
          class="alert alert-error alert-soft items-start"
          role="alert"
          data-testid="artifact-stream-error"
        >
          <Icon
            name="lucide:circle-alert"
            size="18"
            class="shrink-0"
          />
          <div class="min-w-0 grow">
            <p class="font-medium">
              Couldn't save this artifact
            </p>
            <p class="text-sm break-words">
              {{ streamError }}
            </p>
          </div>
        </div>
      </div>
      <div
        v-if="loadError"
        class="absolute inset-0 z-10 grid place-items-center bg-base-100 p-4"
      >
        <div
          v-if="isDeletedVersionError"
          class="flex flex-col items-center gap-3 text-center"
          data-testid="artifact-version-deleted"
        >
          <p class="text-sm text-base-content/60">
            This version was deleted
          </p>
          <button
            v-if="existingVersion"
            type="button"
            class="btn btn-sm hitslop"
            data-testid="artifact-show-existing-version"
            @click="onShowExistingVersion"
          >
            Show v{{ existingVersion }}
          </button>
        </div>
        <p
          v-else-if="isUnavailableError"
          class="text-sm text-base-content/60"
          data-testid="artifact-unavailable"
        >
          Artifact unavailable
        </p>
        <div
          v-else
          class="alert alert-error alert-soft items-start"
          role="alert"
          data-testid="artifact-load-error"
        >
          <Icon
            name="lucide:circle-alert"
            size="18"
            class="shrink-0"
          />
          <div class="grow">
            <p class="font-medium">
              Couldn't load this artifact
            </p>
            <p class="text-sm">
              {{ loadError.message }}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-sm"
            data-testid="artifact-load-retry"
            @click="reloadContent"
          >
            Retry
          </button>
        </div>
      </div>
      <div
        v-show="activeTab === 'preview'"
        :id="previewPanelId"
        :inert="!!loadError"
        role="tabpanel"
        :aria-labelledby="previewTabId"
        class="absolute inset-0"
      >
        <ChatArtifactFrame
          :key="frameKey"
          :title="displayTitle"
          :result="frameResult"
          :partial="framePartial"
          :artifact-id="state.artifactId"
          :version="selectedVersion"
          :source="state.source"
          :share-slug="state.shareSlug"
          @runtime-message="onRuntimeMessage"
          @storage-change="onStorageChange"
        />
      </div>
      <div
        v-if="hasOpenedCode"
        v-show="activeTab === 'code'"
        :id="codePanelId"
        :inert="!!loadError"
        role="tabpanel"
        :aria-labelledby="codeTabId"
        class="absolute inset-0 overflow-auto px-3"
        data-testid="artifact-code"
      >
        <div
          v-if="sourceText && isStreaming"
          class="my-3 overflow-x-auto rounded-box border border-base-300 bg-base-100/50 p-4 text-sm"
          data-testid="artifact-code-stream"
        >
          <ProseCodeStream
            :code="sourceText"
            :language="codeLanguage"
            :theme="codeTheme"
          />
        </div>
        <ChatArtifactCodeView
          v-else-if="sourceText"
          :code="sourceText"
          :language="codeLanguage"
          :cache-key="codeCacheKey"
        />
        <UiSidePanelSkeleton v-else />
      </div>
    </div>
    <p
      class="shrink-0 text-center text-xs text-base-content/60"
      data-testid="artifact-ai-note"
    >
      AI-generated content
    </p>
    <LazyProseMermaidViewer
      v-if="isMermaidViewerOpen"
      v-model:open="isMermaidViewerOpen"
      :source="sourceText"
    />
    <LazyLegalArtifactStorageConsentModal
      v-if="isStorageConsentOpen"
      @close="onStorageConsentClosed"
    />
    <LazyChatArtifactShareModal
      v-if="hasOpenedShare && state.artifactId && shareVersion"
      v-model:open="isShareOpen"
      :artifact-id="state.artifactId"
      :title="displayTitle"
      :current-version="shareVersion"
    />
  </div>
</template>

<script setup lang="ts">
import type {
  ArtifactPayload,
  ToolResultContent,
} from '@besidka/artifacts-protocol'
import { parseError } from 'evlog'
import type {
  ArtifactDetail,
  ArtifactKind,
  ArtifactVersionContent,
} from '#shared/utils/artifacts'
import type { ArtifactRuntimeMessage } from '~/composables/artifacts'
import type { DiagramMenuInput } from '~/types/diagram-export.d'
import type { ArtifactStorageState } from '~/composables/artifact-storage'
import {
  canArtifactStoreProgress,
  resetArtifactStorage,
  usesArtifactStorage,
} from '~/composables/artifact-storage'
import {
  isArtifactUnavailableStatus,
  isArtifactVersionDeletedCode,
  loadArtifactDetail,
  loadArtifactVersion,
  resolveArtifactVersionRefresh,
  useSharedArtifactVersions,
} from '~/composables/artifacts'
import {
  buildArtifactSourceFile,
  buildStandaloneArtifactFile,
  canExportStandaloneHtml,
  downloadArtifactFile,
} from '~/utils/artifact-export'

type ArtifactTab = 'preview' | 'code'

interface LoadError {
  status: number
  message: string
  code?: string
}

const SHARED_BANNER_TEXT
  = 'AI-generated by a Besidka user, not reviewed by Besidka.'
const SHARED_BANNER_WARNING = 'Never enter passwords or payment details here.'
const MAX_RUNTIME_ERRORS = 5
const STREAM_FAILED_TEXT = 'The artifact could not be saved.'
const RESET_STORAGE_ACTION = 'Reset progress'
const PARTIAL_PREVIEW_KINDS = new Set<ArtifactKind>(['html', 'svg', 'markdown'])
const CODE_LANGUAGES: Record<ArtifactKind, string> = {
  html: 'html',
  react: 'jsx',
  svg: 'xml',
  mermaid: 'mermaid',
  markdown: 'markdown',
}

const colorMode = useColorMode()
const panel = useArtifactPanel()
const sidePanel = useSidePanel()
const layout = useSidePanelLayout()
const sharedVersions = useSharedArtifactVersions()
const shareFeature = useFeature('artifacts.share')
const storageFeature = useFeature('artifacts.storage')
const legalConsent = useLegalConsent()
const { loggedIn } = useAuth()
const clipboard = useClipboard({ legacy: true })
const { state, stream } = panel
const { isFullWidth } = sidePanel
const { isDeleting, deleteArtifact, deleteVersion } = useArtifactDelete()

const previewTabId = useId()
const codeTabId = useId()
const previewPanelId = useId()
const codePanelId = useId()
const actionsMenu = useTemplateRef<HTMLDetailsElement>('actionsMenu')
const deleteVersionButton = useTemplateRef<{ reset: () => void }>(
  'deleteVersionButton',
)
const deleteArtifactButton = useTemplateRef<{ reset: () => void }>(
  'deleteArtifactButton',
)
const deleteAnnouncement = shallowRef<string>('')

onClickOutside(actionsMenu, onPressOutsideActionsMenu, { detectIframe: true })
const { isFlippedUp, updatePlacement } = useDropdownPlacement(actionsMenu)

useDropdownKeyboard(actionsMenu)

const activeTab = shallowRef<ArtifactTab>('preview')
const hasOpenedCode = shallowRef<boolean>(false)

watch(activeTab, (tab) => {
  if (tab === 'code') {
    hasOpenedCode.value = true
  }
}, { immediate: true })
const isCodeTabForced = shallowRef<boolean>(false)
const detail = shallowRef<ArtifactDetail | null>(null)
const content = shallowRef<ArtifactVersionContent | null>(null)
const loadError = shallowRef<LoadError | null>(null)
const runtimeErrorsByVersion = shallowRef<
  Record<string, ArtifactRuntimeMessage[]>
>({})
const storageState = shallowRef<ArtifactStorageState>({
  persistent: false,
  keys: 0,
  bytes: 0,
})
const frameKey = shallowRef<number>(0)
const isStorageConsentOpen = shallowRef<boolean>(false)
const isAwaitingFirstSave = shallowRef<boolean>(false)
const isStorageOfferDismissed = useState<boolean>(
  'artifact-storage:offer-dismissed',
  () => false,
)
const isShareOpen = shallowRef<boolean>(false)
const hasOpenedShare = shallowRef<boolean>(false)
const { origin: fixOrigin, askToFix, startNewChat } = useArtifactFix(detail)

let contentRequestId = 0
let detailRequestId = 0

const isShared = computed<boolean>(() => {
  return state.value?.source === 'shared'
})

const isOwner = computed<boolean>(() => {
  return state.value?.source === 'owner'
})

const liveStream = computed(() => {
  const current = stream.value
  const toolCallId = state.value?.toolCallId

  return current && toolCallId && current.toolCallId === toolCallId
    ? current
    : null
})

const isStreaming = computed<boolean>(() => {
  return liveStream.value?.status === 'streaming'
})

const streamError = computed<string | null>(() => {
  const current = liveStream.value

  if (current?.status !== 'failed') {
    return null
  }

  return current.errorText || STREAM_FAILED_TEXT
})

const kind = computed<ArtifactKind | null>(() => {
  if (isStreaming.value) {
    return liveStream.value?.kind ?? state.value?.kind ?? null
  }

  return content.value?.kind ?? state.value?.kind ?? null
})

const displayTitle = computed<string>(() => {
  return content.value?.title
    || state.value?.title
    || liveStream.value?.title
    || 'Artifact'
})

const selectedVersion = computed<number | null>(() => {
  return state.value?.version ?? detail.value?.currentVersion ?? null
})

const latestVersion = computed<number | null>(() => {
  return panel.getLatestVersion(state.value?.artifactId ?? null)
})

const newerVersion = computed<number | null>(() => {
  return getVersionRefresh() === 'offer' ? latestVersion.value : null
})

const versionOptions = computed<number[]>(() => {
  const artifactId = state.value?.artifactId

  if (!artifactId) {
    return []
  }

  if (isOwner.value) {
    const versions = detail.value?.versions.map((entry) => {
      return entry.version
    }) ?? []
    const merged = new Set<number>(versions.filter((version) => {
      return !panel.isVersionDeleted(artifactId, version)
    }))

    if (selectedVersion.value !== null) {
      merged.add(selectedVersion.value)
    }

    return [...merged].sort((left, right) => right - left)
  }

  const referenced = new Set<number>(
    (sharedVersions.value[artifactId] ?? []).filter((version) => {
      return !panel.isVersionDeleted(artifactId, version)
    }),
  )

  if (state.value?.version) {
    referenced.add(state.value.version)
  }

  return [...referenced].sort((left, right) => right - left)
})

const sourceText = computed<string>(() => {
  if (isStreaming.value) {
    return liveStream.value?.content ?? ''
  }

  return content.value?.content ?? ''
})

const codeLanguage = computed<string>(() => {
  return kind.value ? CODE_LANGUAGES[kind.value] : 'text'
})

const codeCacheKey = computed<string | null>(() => {
  const value = content.value

  return value ? `${value.artifactId}:${value.version}` : null
})

const isMermaidCodeTab = computed<boolean>(() => {
  return kind.value === 'mermaid'
    && activeTab.value === 'code'
    && !isStreaming.value
    && !!sourceText.value
})

const mermaidSvg = shallowRef<string>('')
const isMermaidViewerOpen = shallowRef<boolean>(false)
const diagramTheme = useTemplateRef<HTMLElement>('diagramTheme')
const mermaidIdPrefix = `artifact-code-mermaid-${useId()}`
const { renderDiagram } = useDiagramRenderer()

const mermaidMenuInput = computed<DiagramMenuInput>(() => {
  return {
    source: sourceText.value,
    svg: mermaidSvg.value,
    themeElement: () => diagramTheme.value,
  }
})

watch([isMermaidCodeTab, sourceText], async (
  [isVisible, source],
  _previous,
  onCleanup,
) => {
  let isStale = false

  onCleanup(() => {
    isStale = true
  })

  if (!isVisible) {
    return
  }

  mermaidSvg.value = ''

  const result = await renderDiagram(source, { idPrefix: mermaidIdPrefix })

  if (isStale || 'error' in result) {
    return
  }

  mermaidSvg.value = sanitizeDiagramSvg(result.svg)
}, { immediate: true })

const codeTheme = computed<string>(() => {
  return colorMode.value === 'dark' ? CODE_THEME_DARK : CODE_THEME_LIGHT
})

const canDownloadHtml = computed<boolean>(() => {
  return !!kind.value && canExportStandaloneHtml(kind.value)
})

const canResetStorage = computed<boolean>(() => {
  return !!state.value?.artifactId
    && hasArtifactViewerFeatures(state.value.source)
    && storageState.value.persistent
    && storageState.value.keys > 0
})

/**
 * Saved progress is offered only where it changes something: the artifact
 * calls the storage API, the viewer may use it, and the consent for it is
 * known to be missing.
 */
const canOfferStorage = computed<boolean>(() => {
  return canArtifactStoreProgress({
    loggedIn: loggedIn.value,
    featureActive: storageFeature.value.active,
    source: state.value?.source ?? 'shared',
    artifactId: state.value?.artifactId,
  })
  && legalConsent.isCurrent.value
  && !legalConsent.isArtifactConsentGranted('storage')
  && !isStreaming.value
  && usesArtifactStorage(sourceText.value)
})

const isStorageOfferVisible = computed<boolean>(() => {
  return canOfferStorage.value && !isStorageOfferDismissed.value
})

const shareVersion = computed<number | null>(() => {
  return detail.value?.currentVersion ?? null
})

const canShare = computed<boolean>(() => {
  return isOwner.value
    && shareFeature.value.active
    && !!state.value?.artifactId
    && !!shareVersion.value
    && !isStreaming.value
    && !detail.value?.takenDown
})

const { organization } = useSpace()
const { open: openSpaceItemShare } = useSpaceItemShareModal()

const canShareInside = computed<boolean>(() => {
  return organization.value !== null
    && isOwner.value
    && !!state.value?.artifactId
    && !isStreaming.value
    && !loadError.value
    && !detail.value?.takenDown
})

const canDelete = computed<boolean>(() => {
  return isOwner.value
    && !!state.value?.artifactId
    && !isStreaming.value
    && !loadError.value
})

const canDeleteVersion = computed<boolean>(() => {
  const versions = detail.value?.versions ?? []

  return canDelete.value
    && versions.length > 1
    && versions.some(entry => entry.version === selectedVersion.value)
})

const noOriginChatText = computed<string>(() => {
  if (detail.value?.createdVia === 'copy') {
    return 'This is a copy of an artifact of a colleague, so it has no chat.'
  }

  return detail.value?.createdVia === 'mcp'
    ? 'A connected app created this artifact, so it has no chat.'
    : 'The chat that created this artifact was deleted.'
})

const isDeletedVersionError = computed<boolean>(() => {
  return isArtifactVersionDeletedCode(loadError.value?.code)
})

/**
 * The version a viewer of a deleted one can go to: the newest one left for
 * the owner, the newest one the shared chat still has for a visitor.
 */
const existingVersion = computed<number | null>(() => {
  const artifactId = state.value?.artifactId

  if (!artifactId) {
    return null
  }

  return versionOptions.value.find((version) => {
    return !panel.isVersionDeleted(artifactId, version)
  }) ?? null
})

const isUnavailableError = computed<boolean>(() => {
  const error = loadError.value

  return !!error && isArtifactUnavailableStatus(error.status)
})

const runtimeError = computed<ArtifactRuntimeMessage | null>(() => {
  const key = getRuntimeErrorKey(
    state.value?.artifactId,
    selectedVersion.value,
  )

  if (!key) {
    return null
  }

  return runtimeErrorsByVersion.value[key]?.at(-1) ?? null
})

const framePartial = computed<ArtifactPayload | null>(() => {
  const current = liveStream.value

  if (
    !isStreaming.value
    || !current?.content
    || !current.kind
    || !PARTIAL_PREVIEW_KINDS.has(current.kind)
  ) {
    return null
  }

  return {
    kind: current.kind,
    title: current.title || displayTitle.value,
    content: current.content,
  }
})

const frameResult = computed<ToolResultContent | null>(() => {
  const value = content.value

  if (isStreaming.value || !value) {
    return null
  }

  return {
    kind: value.kind,
    title: value.title,
    content: value.content,
    artifactId: value.artifactId,
    version: value.version,
  }
})

useHead({
  meta: computed(() => {
    return isShared.value ? [{ name: 'ai-generated', content: 'true' }] : []
  }),
})

function selectTab(tab: ArtifactTab) {
  closeActionsMenu()
  activeTab.value = tab
  isCodeTabForced.value = false
}

function closeActionsMenu() {
  if (actionsMenu.value?.open) {
    actionsMenu.value.open = false
  }
}

/**
 * The haptic feedback of a countdown clicks a hidden switch in the body. Only
 * a press of the user closes the menu, or the countdown would stop itself.
 */
function onPressOutsideActionsMenu(event: Event) {
  if (event.type === 'click' && !event.isTrusted) {
    return
  }

  closeActionsMenu()
}

function onActionsMenuToggle() {
  updatePlacement()

  if (actionsMenu.value?.open) {
    return
  }

  deleteVersionButton.value?.reset()
  deleteArtifactButton.value?.reset()
}

function getVersionLabel(version: number): string {
  const artifactId = state.value?.artifactId

  return artifactId && panel.isVersionDeleted(artifactId, version)
    ? `v${version} (deleted)`
    : `v${version}`
}

async function loadDetail(options: { keepCurrent?: boolean } = {}) {
  const artifactId = state.value?.artifactId

  if (!options.keepCurrent) {
    detail.value = null
  }

  if (!artifactId || !isOwner.value) {
    return
  }

  const requestId = ++detailRequestId
  const result = await loadArtifactDetail(artifactId, { notify: false })

  if (requestId !== detailRequestId) {
    return
  }

  if (result.ok) {
    panel.markVersionsDeleted(
      artifactId,
      result.value.deletedVersions,
      result.value.currentVersion,
    )
    detail.value = result.value

    return
  }

  if (isArtifactUnavailableStatus(result.status)) {
    panel.markUnavailable(artifactId)
    loadError.value = { status: result.status, message: result.message }
  }
}

function getRuntimeErrorKey(
  artifactId: string | null | undefined,
  version: number | null | undefined,
): string | null {
  if (!artifactId || version === null || version === undefined) {
    return null
  }

  return `${artifactId}:${version}`
}

function clearRuntimeErrors(key: string | null) {
  if (!key || !runtimeErrorsByVersion.value[key]) {
    return
  }

  runtimeErrorsByVersion.value = Object.fromEntries(
    Object.entries(runtimeErrorsByVersion.value).filter(([entryKey]) => {
      return entryKey !== key
    }),
  )
}

watch(() => state.value?.artifactId, () => {
  runtimeErrorsByVersion.value = {}
})

async function reloadContent() {
  const current = state.value
  const version = selectedVersion.value

  if (!current?.artifactId || version === null || isStreaming.value) {
    return
  }

  const requestId = ++contentRequestId

  loadError.value = null

  const result = await loadArtifactVersion({
    artifactId: current.artifactId,
    version,
    source: current.source,
    shareSlug: current.shareSlug,
  }, { notify: false })

  if (requestId !== contentRequestId) {
    return
  }

  if (result.ok) {
    content.value = result.value
    clearRuntimeErrors(getRuntimeErrorKey(
      result.value.artifactId,
      result.value.version,
    ))

    return
  }

  loadError.value = {
    status: result.status,
    message: result.message,
    code: result.code,
  }

  if (isArtifactVersionDeletedCode(result.code)) {
    panel.markVersionsDeleted(
      current.artifactId,
      [version],
      detail.value?.currentVersion ?? null,
    )

    return
  }

  if (isArtifactUnavailableStatus(result.status)) {
    panel.markUnavailable(current.artifactId)
  }
}

watch(
  [() => state.value?.artifactId, () => state.value?.source],
  () => loadDetail(),
  { immediate: true },
)

watch(
  [() => state.value?.artifactId, selectedVersion, isStreaming],
  reloadContent,
  { immediate: true },
)

watch(isStreaming, (streaming) => {
  if (streaming) {
    if (kind.value && !PARTIAL_PREVIEW_KINDS.has(kind.value)) {
      activeTab.value = 'code'
      isCodeTabForced.value = true
    }

    return
  }

  if (isCodeTabForced.value) {
    activeTab.value = 'preview'
    isCodeTabForced.value = false
  }
}, { immediate: true })

watch(kind, (value) => {
  if (
    isStreaming.value
    && value
    && !PARTIAL_PREVIEW_KINDS.has(value)
    && activeTab.value === 'preview'
  ) {
    activeTab.value = 'code'
    isCodeTabForced.value = true
  }
})

function getVersionRefresh() {
  return resolveArtifactVersionRefresh({
    selectedVersion: selectedVersion.value,
    latestVersion: latestVersion.value,
    isVersionPinned: !!state.value?.isVersionPinned,
  })
}

watch(latestVersion, async (version) => {
  const artifactId = state.value?.artifactId

  if (!isOwner.value || version === null || getVersionRefresh() === 'none') {
    return
  }

  await loadDetail({ keepCurrent: true })

  if (state.value?.artifactId !== artifactId) {
    return
  }

  if (getVersionRefresh() === 'switch') {
    panel.selectVersion(latestVersion.value ?? version)
  }
})

function onVersionChange(event: Event) {
  const version = Number((event.target as HTMLSelectElement).value)

  closeActionsMenu()

  if (Number.isSafeInteger(version)) {
    panel.selectVersion(version, detail.value?.currentVersion ?? null)
  }
}

function onShowNewerVersion() {
  if (newerVersion.value) {
    panel.selectVersion(newerVersion.value)
  }
}

function onShowExistingVersion() {
  if (existingVersion.value !== null) {
    panel.selectVersion(
      existingVersion.value,
      detail.value?.currentVersion ?? null,
    )
  }
}

function onRuntimeMessage(message: ArtifactRuntimeMessage) {
  if (message.level !== 'error') {
    return
  }

  const key = getRuntimeErrorKey(
    frameResult.value?.artifactId,
    frameResult.value?.version,
  )

  if (!key) {
    return
  }

  runtimeErrorsByVersion.value = {
    ...runtimeErrorsByVersion.value,
    [key]: [
      ...(runtimeErrorsByVersion.value[key] ?? []),
      message,
    ].slice(-MAX_RUNTIME_ERRORS),
  }
}

async function onCopyCode() {
  closeActionsMenu()

  if (!sourceText.value) {
    return
  }

  await clipboard.copy(sourceText.value)
  useSuccessMessage('Code copied')
}

function onDownloadSource() {
  closeActionsMenu()

  const value = content.value

  if (!value) {
    return
  }

  downloadArtifactFile(buildArtifactSourceFile(value.kind, value.content, {
    title: value.title,
  }))
}

function onDownloadHtml() {
  closeActionsMenu()

  const value = content.value

  if (!value || !canExportStandaloneHtml(value.kind)) {
    return
  }

  downloadArtifactFile(buildStandaloneArtifactFile(value.kind, value.content, {
    title: value.title,
  }))
}

function onStorageChange(value: ArtifactStorageState) {
  storageState.value = value

  if (value.persistent && isAwaitingFirstSave.value) {
    isAwaitingFirstSave.value = false
    useSuccessMessage('Your progress is saved from now on')
  }
}

function onOfferStorage() {
  closeActionsMenu()
  isStorageConsentOpen.value = true
}

function onStorageConsentClosed(isGranted: boolean) {
  isStorageConsentOpen.value = false
  isAwaitingFirstSave.value = isGranted
}

function onOpenShareInside() {
  closeActionsMenu()

  const artifactId = state.value?.artifactId

  if (artifactId && canShareInside.value) {
    openSpaceItemShare({
      kind: 'artifact',
      id: artifactId,
      title: displayTitle.value,
    })
  }
}

async function onResetStorage() {
  closeActionsMenu()

  const artifactId = state.value?.artifactId

  if (!artifactId || !canResetStorage.value) {
    return
  }

  const result = await useConfirm({
    text: 'Reset saved progress?',
    subtitle: `Everything "${displayTitle.value}" saved for you, such as `
      + 'answers and scores, is deleted. This cannot be undone.',
    alert: true,
    actions: [RESET_STORAGE_ACTION],
    labelDecline: 'Cancel',
  })

  if (result?.label !== RESET_STORAGE_ACTION) {
    return
  }

  const reset = resetArtifactStorage(
    artifactId,
    getArtifactViewerQuery(
      state.value?.source ?? 'owner',
      state.value?.shareSlug,
    ),
  )

  frameKey.value += 1

  try {
    await reset
    storageState.value = { ...storageState.value, keys: 0, bytes: 0 }
    useSuccessMessage('Saved progress reset')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Could not reset saved progress',
      parsedException.why,
    )
  }
}

function onOpenShare() {
  closeActionsMenu()

  if (!canShare.value) {
    return
  }

  hasOpenedShare.value = true
  isShareOpen.value = true
}

function onToggleFullWidth() {
  closeActionsMenu()
  sidePanel.toggleFullWidth()
}

function buildFixPrompt(): string | null {
  const error = runtimeError.value

  return error ? buildArtifactFixPrompt(displayTitle.value, error) : null
}

async function onAskToFix() {
  const text = buildFixPrompt()
  const current = state.value

  if (!text || !current || !isOwner.value) {
    return
  }

  await askToFix(text, {
    artifactId: current.artifactId,
    version: selectedVersion.value ?? current.version,
    kind: current.kind,
    title: current.title,
    source: 'owner',
  })
}

async function onStartNewChat() {
  const text = buildFixPrompt()
  const current = state.value

  if (!text || !current || !isOwner.value) {
    return
  }

  await startNewChat(text, {
    artifactId: current.artifactId,
    version: selectedVersion.value ?? current.version,
    kind: current.kind,
    title: current.title,
    source: 'owner',
  })
}

async function onDeleteArtifact() {
  closeActionsMenu()

  const artifactId = state.value?.artifactId

  if (!artifactId || !canDelete.value) {
    return
  }

  await deleteArtifact({
    artifactId,
    title: displayTitle.value,
    needsDialog: !detail.value
      || detail.value.activeShareCount > 0
      || storageState.value.keys > 0,
  })
}

async function onDeleteVersion() {
  closeActionsMenu()

  const artifactId = state.value?.artifactId
  const version = selectedVersion.value

  if (!artifactId || version === null || !canDeleteVersion.value) {
    return
  }

  const versions = detail.value?.versions ?? []
  const fallbackVersion = versions
    .map(entry => entry.version)
    .filter(entry => entry !== version)
    .at(-1) ?? null

  const isDeleted = await deleteVersion({
    artifactId,
    version,
    title: displayTitle.value,
    fallbackVersion,
    pinnedLinkCount: versions.find((entry) => {
      return entry.version === version
    })?.activePinnedShareCount ?? 0,
  })

  if (isDeleted && state.value?.artifactId === artifactId) {
    await loadDetail({ keepCurrent: true })
  }
}
</script>
