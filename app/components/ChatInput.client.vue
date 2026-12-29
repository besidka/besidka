<template>
  <div
    ref="chatInputRef"
    data-testid="chat-input"
    class="js-chat-composer fixed z-50 bottom-0 max-sm:right-0 max-sm:left-0 sm:left-[calc((100vw-var(--side-panel-width,0px))/2)] sm:-translate-x-1/2 sm:w-3xl sm:max-w-chat-column side-panel-follow"
    :class="{
      'translate-y-[calc(100%_+_var(--spacing)_*_4_+_var(--sab))]':
        !visible,
      'max-sm:translate-y-0':
        visible && isChatInputVisibleOnScroll
        && (isKeyboardOpen || !hasSafeAreaBottom),
      'max-sm:translate-y-[var(--sab)]':
        visible && isChatInputVisibleOnScroll
        && !isKeyboardOpen && hasSafeAreaBottom,
      'max-sm:translate-y-[calc(100%-var(--spacing)_*_20)]':
        visible && !isChatInputVisibleOnScroll && isKeyboardOpen,
      'max-sm:translate-y-[calc(100%-var(--spacing)_*_18-var(--sab))]':
        visible && !isChatInputVisibleOnScroll
        && !isKeyboardOpen && hasSafeAreaBottom,
      'max-sm:translate-y-[calc(100%-var(--spacing)_*_18)]':
        visible && !isChatInputVisibleOnScroll
        && !isKeyboardOpen && !hasSafeAreaBottom,
      'sm:translate-y-0': visible && isChatInputVisibleOnScroll,
      'sm:translate-y-[calc(100%-var(--spacing)_*_14)]':
        visible && !isChatInputVisibleOnScroll,
      '!translate-y-full': anyMessagesSelected
    }"
    :style="[composerTransitionStyle, keyboardLiftStyle]"
  >
    <LazyChatInputFilesDropZone
      v-if="$device.isDesktop && !isResearchMode"
      @files-dropped="uploadFiles"
    />
    <div
      v-show="visible && !anyMessagesSelected"
      class="absolute bottom-full left-0 right-0 flex flex-col pointer-events-none *:pointer-events-auto"
      data-testid="chat-input-overlays"
    >
      <LazyChatScroll
        v-show="isChatScrollButtonVisible && !commands.isOpen.value"
      />
      <ChatInputCommandPicker
        ref="commandPicker"
        :is-open="commands.isOpen.value"
        :matches="commands.matches.value"
        :active-index="commands.activeIndex.value"
        :has-no-commands="commands.hasNoCommands.value"
        @pick="commands.pick"
      />
      <ChatInputToolApprovalChip />
      <ChatInputConnectorSuggestion
        v-if="connectorSuggestion"
        :title="connectorSuggestion.title"
        :is-at-limit="composerConnectors.isAtLimit.value
          && connectorSuggestion.toolMode === 'manual'"
        :is-saving="composerConnectors.isSaving.value"
        @turn-on="turnOnSuggestedConnector"
        @dismiss="dismissSuggestedConnector"
      />
      <ChatInputModelNotice
        v-if="chatModelNotice"
        :text="chatModelNotice"
        @dismiss="dismissChatModelNotice"
      />
      <ChatInputVoiceInputNotice
        v-if="voiceInput.notice.value"
        :notice="voiceInput.notice.value"
        @start="voiceInput.acknowledgeAndStart"
        @retry="voiceInput.retryFailed"
        @dismiss="voiceInput.dismissNotice"
        @choose-model="chooseVoiceModel"
      />
      <ChatInputVoiceCallNotice
        v-if="voiceCall.notice.value && !voiceCall.isActive.value"
        :notice="voiceCall.notice.value"
        @start="voiceCall.start(true)"
        @dismiss="voiceCall.notice.value = null"
      />
      <ChatInputReadAloudNotice
        v-if="readAloud.notice.value"
        :notice="readAloud.notice.value"
        @start="readAloud.acknowledge"
        @use-device="readAloud.switchToDevice"
        @dismiss="readAloud.dismissNotice"
      />
      <ChatInputReadAloudPlayer
        v-if="readAloud.isActive.value"
        :status="readAloud.status.value"
        :piece="readAloud.piece.value"
        :piece-count="readAloud.pieceCount.value"
        :cost="readAloud.cost.value"
        :voice-name="readAloud.voiceName.value"
        @pause="readAloud.pause"
        @resume="readAloud.resume"
        @stop="readAloud.stop"
      />
    </div>
    <span
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="voice-input-live-region"
    >{{ voiceInput.announcement.value }}</span>
    <div class="flex justify-center w-full px-2">
      <UiBubble
        class="relative z-20 grow !p-0 !rounded-b-none !border-8 !border-b-0 !border-accent/40"
      >
        <div
          class="p-1 pb-0 bg-transparent"
          :class="{
            'max-sm:pb-[calc(var(--spacing)_*_20_+_var(--sab))]':
              !isKeyboardOpen,
            'pt-0.5 px-1.5': files.length || rowTiles.length
              || pastedTexts.length || checkingLinkIds.length
          }"
        >
          <ChatInputFilesAttachedGoogleLinkAnnouncement
            :count="linkSuggestions.length"
          />
          <!-- Attached Files Preview with Upload Progress -->
          <LazyChatInputFilesAttachedPreview
            :files="files"
            :resolve-delivery="resolveDelivery"
            :resolve-delivery-with-run-code="resolveDeliveryWithRunCode"
            :uploading-files="uploadingFiles"
            :converted-from-xls-keys="convertedFromXlsKeys"
            :uploading-count="uploadingCount"
            :drive-imports="driveImports"
            :tiles="rowTiles"
            :pasted-texts="pastedTexts"
            :checking-link-count="checkingLinkIds.length"
            @dismiss-drive-import="dismissDriveImport"
            @pick-again-drive-import="pickAgain"
            @open-tile="openTile"
            @open-text="openTextFile"
            @open-pasted="openPastedText"
            @remove-pasted="removePastedText"
            @remove-tile="removeTile"
            @remove="removeAttachedFile"
            @remove-all="removeAllFiles"
            @cancel="cancelUpload"
            @retry="retryUpload"
            @cancel-all="cancelAllUploads"
          />
          <ChatInputVoiceCallBar
            v-if="voiceCall.isActive.value"
            :status="voiceCall.status.value"
            :is-muted="voiceCall.isMuted.value"
            :is-sound-blocked="voiceCall.isSoundBlocked.value"
            :elapsed-seconds="voiceCall.elapsedSeconds.value"
            :cost="voiceCall.cost.value"
            :voice-name="voiceCall.voiceName.value"
            :read-level="voiceCall.readLevel"
            @toggle-mute="voiceCall.toggleMute"
            @stop-answer="voiceCall.stopAnswer"
            @end="voiceCall.end()"
          />
          <div v-show="!voiceCall.isActive.value" class="relative">
            <LazyChatInputCommandMirror
              v-if="mirrorRanges.length > 0"
              :textarea="textarea"
              :text="input"
              :ranges="mirrorRanges"
            />
            <textarea
              ref="textarea"
              v-model="input"
              data-testid="chat-input-textarea"
              class="js-chat-input-textarea textarea relative p-2 textarea-ghost !bg-transparent w-lg max-w-full !w-full h-12 max-h-[50dvh] rounded-sm border-0 no-scrollbar resize-none !outline-none"
              :placeholder="textareaPlaceholder"
              :disabled="displayStop"
              :role="commands.isEnabled.value ? 'combobox' : undefined"
              :aria-expanded="commands.isEnabled.value
                ? commands.isOpen.value
                : undefined
              "
              :aria-controls="commands.isOpen.value
                ? commandPicker?.listId
                : undefined
              "
              :aria-activedescendant="commands.isOpen.value
                ? commandPicker?.activeOptionId
                : undefined
              "
              :aria-autocomplete="commands.isEnabled.value ? 'list' : undefined"
              @keydown="onTextareaKeydown"
              @keyup="commands.refresh"
              @click="commands.refresh"
              @select="commands.refresh"
              @input="commands.refresh"
              @compositionstart="commands.onCompositionStart"
              @compositionend="commands.onCompositionEnd"
              @beforeinput="onTextareaBeforeInput"
              @paste="onComposerPaste"
              @focus="onTextareaFocus"
              @blur="onTextareaBlur"
            />
          </div>
          <div
            v-show="!voiceCall.isActive.value"
            class="flex items-center justify-between gap-2 p-2 pb-0"
          >
            <ChatInputVoiceInputRecordingBar
              v-if="voiceInput.isActive.value"
              :status="voiceInput.status.value"
              :voice="voiceInput.isVoiceHeard.value"
              :in-flight="voiceInput.inFlight.value"
              :read-level="voiceInput.readLevel"
            />
            <div
              v-show="!voiceInput.isActive.value"
              class="flex items-center gap-1 min-w-0"
            >
              <div class="min-w-0">
                <LazyChatInputModelsTrigger hydrate-on-idle />
              </div>
              <ChatInputToolsMenu
                ref="toolsMenu"
                :state="toolsState"
                :tiles="tiles"
                @select-web-search-provider="selectWebSearchProvider"
                @select-exa-search-level="selectExaSearchLevel"
                @toggle-auto-web-search="setAutoWebSearchPreferred"
                @toggle-image-generation="toggleImageGeneration"
                @toggle-code-execution="toggleCodeExecution"
                @toggle-deep-research="toggleDeepResearch"
                @select-research-preset="setResearch({ preset: $event })"
                @select-reasoning-level="selectReasoningLevel"
                @save-default-reasoning-level="saveDefaultReasoningLevel"
                @open-project-picker="emit('open-project-picker')"
                @open-files-upload="openFilesModal('upload')"
                @open-artifact-picker="openArtifactPicker"
                @open-google-drive="attachFromDrive"
                @open-skills-picker="openSkillPicker"
                @open-connectors-picker="openConnectorPicker"
                @update:use-memory="setMemoryUsage"
                @remove-tile="removeTile"
              />
            </div>
            <div
              class="flex items-center"
              :class="isMiniMicVisible || isVoiceCallOffered
                ? 'gap-3'
                : 'gap-2'"
            >
              <ChatInputVoiceInputMiniButton
                v-if="isMiniMicVisible"
                :label="voiceButtonLabel"
                @start="voiceInput.start('button')"
              />
              <ChatInputVoiceCallStartButton
                v-if="isVoiceCallOffered"
                @start="startVoiceCall"
              />
              <UiButton
                v-show="displayStop"
                data-testid="stop-generation"
                mode="accent"
                circle
                title="Stop"
                icon-name="lucide:square"
                icon-only
                tooltip-position="left"
                @click="onStopClick"
              />
              <UiButton
                v-show="canShowRegenerate"
                data-testid="regenerate"
                mode="accent"
                soft
                circle
                :title="regenerateButtonTitle"
                icon-name="lucide:refresh-ccw"
                icon-only
                tooltip-position="left"
                @click="onRegenerate"
              />
              <UiButton
                v-show="!displayStop && !canShowRegenerate"
                data-testid="send-message"
                :data-mode="mainButtonMode"
                mode="accent"
                circle
                :disabled="mainButtonMode === 'send'
                  && (!hasMessage || isSending || isClarifying
                    || researchJobActive || isDriveBusy)"
                :title="mainButtonTitle"
                :icon-name="mainButtonIcon"
                icon-only
                tooltip-position="left"
                @pointerdown="onMainButtonPointerdown"
                @click="onMainButtonClick"
              >
                <template
                  v-if="mainButtonMode === 'busy'"
                  #icon
                >
                  <Icon
                    name="lucide:loader-circle"
                    size="20"
                    class="animate-spin"
                  />
                </template>
              </UiButton>
            </div>
          </div>

          <!--
            AI Act Art. 50(1) disclosure. Must stay LAST: the collapsed states
            reveal a fixed strip from the container's top, so anything above the
            textarea eats into the draft text visible while peeking.
          -->
          <p class="px-3 pb-2 text-center text-2xs text-base-content/60">
            AI can make mistakes.
            <NuxtLink to="/terms-of-use" class="link link-accent">
              Terms of Use
            </NuxtLink>
          </p>
        </div>
      </UiBubble>
    </div>
  </div>
  <ClientOnly>
    <LazyChatInputFilesModal
      ref="filesModalRef"
      :attached-ids="attachedIds"
      :can-attach-media-type="canAttachMediaType"
      :resolve-delivery="resolveDelivery"
      @attach="onFilesAttached"
      @detach="onFilesDetached"
      @replace="onAttachedFileReplaced"
      @upload="uploadFiles"
    />
    <LazyChatInputArtifactPicker
      v-if="isArtifactPickerMounted && isArtifactAttachEnabled"
      v-model:open="isArtifactPickerOpen"
      @pick="onArtifactPicked"
    />
    <LazyChatInputConnectorPicker
      v-if="isConnectorPickerMounted && isConnectorsEnabled"
      v-model:open="isConnectorPickerOpen"
      :items="composerConnectors.items.value"
      :disabled-items="composerConnectors.disabledItems.value"
      :refused-items="composerConnectors.refusedItems.value"
      :waiting-items="composerConnectors.waitingItems.value"
      :selected-ids="composerConnectors.selectedIds.value"
      :off-ids="composerConnectors.offIds.value"
      :is-at-limit="composerConnectors.isAtLimit.value"
      :is-saving="composerConnectors.isSaving.value"
      :besidka="besidkaPickerRow"
      :google-rows="isOffWithFreeModel('google')
        ? []
        : composerGoogleTools.rows.value"
      :google-saving-services="composerGoogleTools.savingServices.value"
      :google-choice-state="composerGoogleTools.choiceState.value"
      :google-announcement="composerGoogleTools.announcement.value"
      :is-loaded="composerConnectors.isLoaded.value"
      :is-registry-available="connectorsRegistryFeature.active"
      @toggle="composerConnectors.toggle"
      @enable="composerConnectors.enable"
      @set-all="composerConnectors.setAll"
      @toggle-besidka="composerBesidkaTools.toggle"
      @toggle-google="composerGoogleTools.toggle"
      @retry-google="composerGoogleTools.retry"
      @choose-model="chooseAnotherModel"
    />
    <LazyChatInputSkillPicker
      v-if="isSkillPickerMounted && composerSkills.isVisible.value"
      v-model:open="isSkillPickerOpen"
      :items="composerSkills.items.value"
      :selected-id="skillInvocation.invocation.value?.skillId ?? null"
      :can-run-scripts="canRunSkillScripts"
      @pick="onSkillSelected"
    />
    <LazyChatTextFileModal
      v-if="openedPastedText"
      :key="openedPastedText.id"
      v-model:open="isTextModalOpen"
      :name="PASTED_TEXT_NAME"
      :content="openedPastedText.content"
      can-insert
      @save="savePastedText"
      @insert="insertPastedText"
    />
    <LazyChatTextFileModal
      v-else-if="openedTextFile"
      :key="openedTextFile.storageKey"
      v-model:open="isTextModalOpen"
      :name="openedTextFile.name"
      :size="openedTextFile.size"
      :url="getFileUrl(openedTextFile.storageKey)"
      :download-url="getFileDownloadUrl(openedTextFile.storageKey)"
      is-readonly
    />
  </ClientOnly>
</template>
<script setup lang="ts">
import type { StyleValue } from 'vue'
import type { ChatStatus } from 'ai'
import type { Tools } from '#shared/types/chats.d'
import type { ComposerSkillItem } from '~/composables/composer-skills'
import type { FileMetadata } from '#shared/types/files.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { isWebSearchTool } from '#shared/utils/message-metadata'
import { limitReasoningLevel } from '#shared/utils/tool-switches'
import type { AttachedFile, FileSourceFilter } from '~/types/file-manager'
import type {
  FileDeliveryResolver,
  FileRejection,
} from '~/utils/file-delivery-hints'
import type { TextSnapshot } from '~/composables/markdown-textarea'
import type { PastedText } from '~/utils/pasted-text'
import type { ComposerMirrorRange } from '~/utils/composer-mirror-ranges'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import type { WebSearchSelection } from '~/types/web-search'
import type {
  AttachedArtifact,
  ChatInputTile,
  ChatInputTileId,
  ChatInputToolsState,
  ReasoningMode,
  ToolsSection,
} from '~/types/chat-input-tools'
import type { ArtifactSummary } from '#shared/utils/artifacts'
import type { GoogleDrivePickContext } from '~/composables/google-drive-pick-context'
import type { GoogleDrivePickDraft } from '~/composables/google-drive-pick-return'
import { ARTIFACT_ATTACHMENTS_MAX } from '#shared/utils/artifacts'
import { LazyChatInputFilesModal } from '#components'
import {
  SIDE_PANEL_TRANSITION_DURATION,
  SIDE_PANEL_TRANSITION_EASING,
  SIDE_PANEL_TRANSITION_MS,
} from '~/composables/side-panel'

const props = defineProps<{
  stopped?: boolean
  messagesLength: MaybeRefOrGetter<number>
  stop: () => void
  regenerate: () => void
  displayRegenerate?: boolean
  displayStop?: boolean
  isClarifying?: boolean
  /**
   * The page still creates the chat for the message before this one, and
   * drops a second submit.
   */
  isSending?: boolean
  researchJobActive?: boolean
  /** The questions or the start card of a custom research are open. */
  isResearchSetupOpen?: boolean
  status?: ChatStatus
  projectContext?: {
    id: string
    name: string
  } | null
  displayProjectPicker?: boolean
  anyMessagesSelected?: boolean
}>()

const emit = defineEmits<{
  'submit': []
  'clear-project-context': []
  'open-project-picker': []
}>()

const route = useRoute()
const { isDesktop } = useDevice()
const {
  isWebSearchSupported,
  isToolCallingSupported,
  webSearchProviderOptions,
  isImageGenerationSupported,
  isImageGenerationRequired,
  canAttachMediaType,
  fileDeliveryContext,
  isReasoningSupported,
  isReasoningAlwaysOn,
  reasoningCapability,
  reasoningMenuLevels,
  canDisableReasoningLevel,
  isDeepResearchModel,
  researchConfig,
  isSelectedModelKeyless,
  selectedTransferProviderId,
  selectedModelKeyOwnerLabel,
  isModelCapabilityResolved,
  isSelectedModelOff,
  isSelectedModelUnavailable,
  selectedModelId,
  selectedModelBillingProviderId,
  isCodeExecutionSupported,
} = useChatInput()

const { getKeyAdder, describeMissingKey } = useKeyAccess()

useStarterModel()

const {
  notice: chatModelNotice,
  dismiss: dismissChatModelNotice,
} = useChatModelNotice()

const codeExecutionFeature = useFeature('code-execution')
const codeExecutionFilesFeature = useFeature('code-execution.files')
const toolApprovalsFeature = useFeature('tool-approvals')
const skillScriptsFeature = useFeature('skills.scripts')
const { features: loadedFeatures } = useFeatures()
const { ensureSendConsent } = useLegalConsent()
const {
  isAvailable: isAutoWebSearchAvailable,
  isPreferred: isAutoWebSearchPreferred,
  setPreferred: setAutoWebSearchPreferred,
} = useAutoWebSearch()
const {
  defaultReasoningLevel,
  setDefaultReasoningLevel,
  research: researchSettings,
  setResearch,
} = useUserSetting()
const { hasSafeAreaBottom } = useDeviceSafeArea()
const { visible } = useAnimateAppear()
const nuxtApp = useNuxtApp()
const prefStorage = usePreferenceStorage()

const message = defineModel<string>('message', {
  default: '',
})

const files = defineModel<FileMetadata[]>('files', {
  default: () => [],
})

const memoryExcluded = defineModel<boolean | null>('memoryExcluded', {
  default: null,
})

const attachedArtifacts = defineModel<AttachedArtifact[]>('attachedArtifacts', {
  default: () => [],
})

const { space, isFeatureGroupOff } = useSpacePolicy()
const {
  missingToolLabels,
  offTools,
  isOffWithFreeModel,
} = useFreeModelTools()

/** The switch of the message has nothing to decide then. */
const isMemoryOff = computed<boolean>(() => {
  return isFeatureGroupOff('memory') || isOffWithFreeModel('memory')
})

function setMemoryUsage(isUsed: boolean) {
  memoryExcluded.value = !isUsed
}

const tools = defineModel<Tools>('tools', {
  default: () => [],
})

const reasoning = defineModel<ReasoningLevel>('reasoning', {
  default: 'off',
})

const effectiveDefaultReasoningLevel = computed<ReasoningLevel>(() => {
  return limitReasoningLevel(resolveInitialReasoningLevel(
    defaultReasoningLevel.value,
    prefStorage.getItem('settings_reasoning_level'),
  ), offTools.value)
})

const missingKeyWarning = computed<string>(() => {
  return describeMissingKey(
    `${selectedModelKeyOwnerLabel.value} API key`,
    'to send this message',
  )
})

const missingKeyAdvice = computed<string>(() => {
  switch (getKeyAdder()) {
    case 'organization':
      return 'Open the Keys page of the organization to add it, or pick a '
        + 'model that has a key.'
    case 'nobody':
      return 'You can also pick a model that has a key.'
    default:
      return 'Open Profile → API Keys to add it, or pick a model you have a '
        + 'key for.'
  }
})

const unavailableModelWarning = computed<string>(() => {
  if (isSelectedModelOff.value) {
    return `${space.value?.name} does not offer this model. Pick another model.`
  }

  return `This model is no longer available on `
    + `${selectedModelKeyOwnerLabel.value}. Pick another model.`
})

const regenerateButtonTitle = computed<string>(() => {
  if (isSelectedModelUnavailable.value) {
    return unavailableModelWarning.value
  }

  if (isSelectedModelKeyless.value) {
    return missingKeyWarning.value
  }

  return 'Regenerate'
})

/**
 * Kept clickable rather than disabled: a dead button explains nothing on
 * touch, where the title never surfaces, and this is a state the user has to
 * leave deliberately by adding a key.
 */
function warnAboutMissingKey() {
  useWarningMessage(
    `${missingKeyWarning.value}.`,
    missingKeyAdvice.value,
  )
}

/**
 * Mirrors `warnAboutMissingKey()` above: kept clickable rather than disabled,
 * and the user leaves this state deliberately by picking another model.
 */
function warnAboutUnavailableModel() {
  useWarningMessage(
    unavailableModelWarning.value,
    'Open the model picker and choose another model to continue.',
  )
}

async function onRegenerate() {
  if (isSelectedModelUnavailable.value) {
    return warnAboutUnavailableModel()
  }

  if (isSelectedModelKeyless.value) {
    return warnAboutMissingKey()
  }

  if (!await ensureSendConsent(selectedTransferProviderId.value)) {
    return
  }

  props.regenerate()
}

const SENDING_REASON
  = 'Your last message is still being sent. Please wait a moment.'

const sendButtonTitle = computed<string>(() => {
  if (isSelectedModelUnavailable.value) {
    return unavailableModelWarning.value
  }

  if (isSelectedModelKeyless.value) {
    return missingKeyWarning.value
  }

  if (isDriveBusy.value) {
    return GOOGLE_DRIVE_BUSY_REASON
  }

  if (props.researchJobActive) {
    return 'Research in progress — please wait'
  }

  if (props.isSending && hasMessage.value) {
    return SENDING_REASON
  }

  if (props.isClarifying) {
    return 'Please wait for the research questions to finish loading'
  }

  return hasMessage.value ? 'Send Message' : 'Message is required'
})

const { bottomInset, isKeyboardOpen } = useVisualViewportInset()

const COMPOSER_TRANSITIONS = [
  ['transform', '500ms', 'ease-in-out'],
  ['translate', '500ms', 'ease-in-out'],
  ['scale', '500ms', 'ease-in-out'],
  ['rotate', '500ms', 'ease-in-out'],
  ['bottom', '250ms', 'ease-out'],
] as const
const SIDE_PANEL_FOLLOW_TRANSITIONS = [
  ['left', SIDE_PANEL_TRANSITION_DURATION, SIDE_PANEL_TRANSITION_EASING],
  ['max-width', SIDE_PANEL_TRANSITION_DURATION, SIDE_PANEL_TRANSITION_EASING],
] as const

const { isVisible: isSidePanelVisible } = useSidePanel()
const isFollowingSidePanel = shallowRef<boolean>(isSidePanelVisible.value)

watch(isSidePanelVisible, (visible, _wasVisible, onCleanup) => {
  if (visible) {
    isFollowingSidePanel.value = true

    return
  }

  const timeout = setTimeout(() => {
    isFollowingSidePanel.value = false
  }, SIDE_PANEL_TRANSITION_MS * 2)

  onCleanup(() => {
    clearTimeout(timeout)
  })
})

const composerTransitionStyle = computed<StyleValue>(() => {
  const transitions = isFollowingSidePanel.value
    ? [...COMPOSER_TRANSITIONS, ...SIDE_PANEL_FOLLOW_TRANSITIONS]
    : COMPOSER_TRANSITIONS

  return {
    transitionProperty: transitions.map(([property]) => {
      return property
    }).join(', '),
    transitionDuration: transitions.map(([, duration]) => {
      return duration
    }).join(', '),
    transitionTimingFunction: transitions.map(([, , timing]) => {
      return timing
    }).join(', '),
  }
})

const keyboardLiftStyle = computed<StyleValue>(() => {
  if (!isKeyboardOpen.value) {
    return {}
  }

  return { bottom: `${bottomInset.value}px` }
})

const blurTimeout = ref<NodeJS.Timeout | null>(null)

function onKeyboardFocus() {
  if (blurTimeout.value) {
    clearTimeout(blurTimeout.value)
  }

  nuxtApp.callHook('device-keyboard:state-changed', true)

  nextTick(() => {
    if (!isChatInputVisibleOnScroll.value) {
      nuxtApp.callHook('chat:scroll-to-bottom')
    }
  })
}

function onKeyboardBlur() {
  if (blurTimeout.value) {
    clearTimeout(blurTimeout.value)
  }

  blurTimeout.value = setTimeout(() => {
    nuxtApp.callHook('device-keyboard:state-changed', false)

    blurTimeout.value = null
  }, 150)
}
const scrollContainerRef = ref<HTMLDivElement | null>(null)
const messagesContainerRef = ref<HTMLDivElement | null>(null)
const { arrivedState, measure } = useScroll(scrollContainerRef)
const { height: scrollContainerHeight } = useElementSize(scrollContainerRef)
const { height: messagesContainerHeight } = useElementSize(messagesContainerRef)

nuxtApp.hook('chat:rendered', (container) => {
  if (!container.value) {
    return
  }

  scrollContainerRef.value = container.value
  messagesContainerRef.value = container.value.querySelector('.js-chat-messages-container')
})

nuxtApp.hook('chat-spacer:changed', () => measure())

nuxtApp.hook('chat:attach-file', async (file) => {
  onFilesAttached([file])
  await nextTick()

  const measuredHeight = chatInputRef.value?.offsetHeight

  // chat-input:height's own watcher (below) reports a height with a typed
  // draft as `isDraftTyped`, so the spacer does not change on every new line.
  // A file attached to a typed draft must change it, so measure and report
  // directly here. The watcher and its ResizeObserver can also be delayed or
  // throttled (e.g. a backgrounded tab).
  if (measuredHeight) {
    nuxtApp.callHook('chat-input:height', measuredHeight)
  }

  nuxtApp.callHook('chat:scroll-to-bottom')
})

const deepResearch = useComposerDeepResearch()
const maxResearchFeature = useFeature('research.custom.max')

/** Either way the next message starts a research job, not a chat reply. */
const isResearchMode = computed<boolean>(() => {
  return isDeepResearchModel.value || deepResearch.isOn.value
})

const isCodeExecutionFilesAvailable = computed<boolean>(() => {
  return isCodeExecutionSupported.value
    && !isResearchMode.value
    && codeExecutionFeature.value.active
    && codeExecutionFilesFeature.value.active
})

const isCodeExecutionFilesActive = computed<boolean>(() => {
  return tools.value.includes('code_execution')
    && isCodeExecutionFilesAvailable.value
})

const resolveDelivery = computed<FileDeliveryResolver>(() => {
  return createFileDeliveryResolver({
    ...fileDeliveryContext.value,
    codeExecutionFiles: isCodeExecutionFilesActive.value,
  })
})

const resolveDeliveryWithRunCode = computed<
  FileDeliveryResolver | undefined
>(() => {
  if (!isCodeExecutionFilesAvailable.value) {
    return undefined
  }

  return createFileDeliveryResolver({
    ...fileDeliveryContext.value,
    codeExecutionFiles: true,
  })
})

const {
  uploadFiles,
  uploadingFiles,
  convertedFromXlsKeys,
  uploadingCount,
  cancelUpload,
  retryUpload,
  cancelAllUploads,
  removeAttachedFile,
  removeAllFiles,
} = useChatFiles(files, canAttachMediaType, resolveDelivery)

const isPersonalGoogleDriveActive = usePersonalGoogleDrive()
const isGoogleDriveActive = computed<boolean>(() => {
  return isPersonalGoogleDriveActive.value && !isOffWithFreeModel('google')
})
const { user: sessionUser } = useAuth()
const drivePickContext: GoogleDrivePickContext = {
  isReplyStreaming: () => {
    return props.status === 'submitted' || props.status === 'streaming'
  },
  saveDraft: (source) => {
    if (!sessionUser.value) {
      return
    }

    saveGoogleDrivePickDraft({
      path: route.path,
      userId: String(sessionUser.value.id),
      source,
      text: message.value,
      files: files.value,
    })
  },
}

provide(GOOGLE_DRIVE_PICK_CONTEXT_KEY, drivePickContext)

function restoreDrivePickDraft(draft: GoogleDrivePickDraft) {
  if (!message.value.trim() && draft.text) {
    message.value = draft.text
  }

  const existingKeys = new Set(files.value.map(file => file.storageKey))
  const restoredFiles = draft.files.filter((file) => {
    return !existingKeys.has(file.storageKey)
  })

  if (restoredFiles.length > 0) {
    files.value = [...files.value, ...restoredFiles]
  }
}

const { routeSlug: chatRouteSlug } = useChatRoute()
const { rememberChatGoogleData } = useChatGoogleData()
const {
  driveImports,
  importingCount: driveImportingCount,
  isDriveBusy,
  isCheckingGoogleConnection,
  linkSuggestions,
  checkingLinkIds,
  attachFromDrive,
  pickAgain,
  detectLinks,
  cancelChecksForRemovedLinks,
  acceptAllLinkSuggestions,
  dismissAllLinkSuggestions,
  dismissDriveImport,
  importPickResult,
} = useChatDriveFiles(files, onFilesAttached, {
  isAvailable: () => !isResearchMode.value,
  pickContext: drivePickContext,
})

const { requestOpen: requestFilesModalOpen } = useFilesModalHandoff()

useGoogleDrivePickReturn({
  restoreDraft: restoreDrivePickDraft,
  importComposerPick: importPickResult,
  onLibraryImported: () => {
    requestFilesModalOpen('select', route.path, 'google')
  },
})

const GOOGLE_LINK_DETECTION_DELAY_MS = 800
const GOOGLE_PASTE_WINDOW_MS = 500

let isPastedLinkPending = false
let pastedLinkTimer: ReturnType<typeof setTimeout> | undefined

function onComposerPaste(event: ClipboardEvent) {
  const pastedText = event.clipboardData?.getData('text/plain') ?? ''

  if (extractGoogleDriveLinks(pastedText).length > 0) {
    isPastedLinkPending = true
    clearTimeout(pastedLinkTimer)
    pastedLinkTimer = setTimeout(() => {
      isPastedLinkPending = false
    }, GOOGLE_PASTE_WINDOW_MS)
  }

  onMarkdownPaste(event)
}

watch(message, (text, _previousText, onCleanup) => {
  cancelChecksForRemovedLinks(text)

  if (!text.trim()) {
    return
  }

  if (isPastedLinkPending) {
    isPastedLinkPending = false
    clearTimeout(pastedLinkTimer)
    detectLinks(text)

    return
  }

  const timer = setTimeout(() => {
    detectLinks(text)
  }, GOOGLE_LINK_DETECTION_DELAY_MS)

  onCleanup(() => clearTimeout(timer))
})

onBeforeUnmount(() => {
  clearTimeout(pastedLinkTimer)
})

watch(resolveDelivery, (resolve) => {
  const rejections = files.value.flatMap((file) => {
    const rejection = getFileRejection(file, resolve)

    return rejection && isModelCapabilityRejection(rejection)
      ? [{ file, rejection }]
      : []
  })

  if (rejections.length === 0) {
    return
  }

  const rejectedFiles = rejections.map(({ file }) => file)

  files.value = files.value.filter(file => !rejectedFiles.includes(file))

  for (const message of getRejectionMessages(
    rejections.map(({ rejection }) => rejection),
    canAttachMediaType.value,
  )) {
    useWarningMessage(message)
  }
}, { flush: 'post' })

/**
 * The level the user asked for before the model replaced it with a supported
 * one (the default effort on a model that cannot stop reasoning, or the next
 * stronger level on a model lacking the requested one), so switching back to
 * a model that can honor it restores that level instead of keeping the
 * substitute.
 */
const reasoningLevelBeforeClamp = shallowRef<ReasoningLevel | null>(null)

/**
 * Re-clamps the live level only when the model's capability really changed,
 * never on a rebuilt but equal capability object (see "Default reasoning
 * level" in docs/chats/chat-input-tools-menu.md).
 */
watch(
  [isReasoningSupported, reasoningCapability, isModelCapabilityResolved],
  (
    [supported, capability, isResolved],
    [
      wasSupported,
      previousCapability,
      wasResolved,
    ] = [undefined, undefined, undefined],
  ) => {
    if (!isResolved) {
      return
    }

    const isCapabilityUnchanged = supported === wasSupported
      && isResolved === wasResolved
      && isSameReasoningCapability(capability, previousCapability)

    if (isCapabilityUnchanged) {
      return
    }

    if (!supported || !capability) {
      reasoning.value = 'off'
      reasoningLevelBeforeClamp.value = null

      return
    }

    const desiredLevel = reasoningLevelBeforeClamp.value ?? reasoning.value

    const resolvedLevel = resolveSupportedReasoningLevel(
      desiredLevel,
      capability,
    )

    reasoningLevelBeforeClamp.value = resolvedLevel === desiredLevel
      ? null
      : desiredLevel
    reasoning.value = resolvedLevel
  },
  {
    immediate: true,
    flush: 'post',
  },
)

watch(
  [
    webSearchProviderOptions,
    isImageGenerationSupported,
    isImageGenerationRequired,
    isModelCapabilityResolved,
  ],
  ([
    searchOptions,
    imageGenerationSupported,
    imageGenerationRequired,
    isResolved,
  ], [
    ,
    ,
    wasImageGenerationRequired,
  ] = [undefined, undefined, undefined, undefined]) => {
    if (!isResolved) {
      return
    }

    if (imageGenerationRequired) {
      tools.value = ['image_generation']

      return
    }

    if (wasImageGenerationRequired) {
      tools.value = tools.value.filter((tool) => {
        return tool !== 'image_generation'
      })
    }

    tools.value = tools.value.filter((tool) => {
      if (isWebSearchTool(tool)) {
        const option = searchOptions.find((candidate) => {
          return candidate.value === tool
        })

        return !!option?.enabled && !tools.value.includes('image_generation')
      }

      if (tool === 'image_generation') {
        return imageGenerationSupported
      }

      return true
    })
  },
  {
    immediate: true,
    flush: 'post',
  },
)

const { textarea, input } = useTextareaAutosize({
  input: message,
})

function focusMessageAtEnd() {
  const element = textarea.value

  if (!element) {
    return
  }

  element.focus({ preventScroll: true })
  element.setSelectionRange(element.value.length, element.value.length)
}

const prefilledTexts = shallowRef<string[]>([])

async function prefillMessage(text: string) {
  await voiceInput.finalize()

  const draft = message.value.trimEnd()

  prefilledTexts.value = [...prefilledTexts.value, text]

  message.value = draft ? `${draft}\n\n${text}` : text
  await nextTick()
  focusMessageAtEnd()
}

nuxtApp.hook('chat-input:prefill', prefillMessage)

const chatInputPrefill = useChatInputPrefill()

const pendingArtifact = shallowRef<AttachedArtifact | null>(
  chatInputPrefill.takeArtifact(),
)

onMounted(async () => {
  const pendingText = chatInputPrefill.take()

  if (pendingText) {
    await prefillMessage(pendingText)
  }
})

nuxtApp.hook('chat-input:attach-artifact', (artifact) => {
  pendingArtifact.value = artifact
})

const {
  onPaste: onMarkdownPaste,
  onKeydown: onMarkdownKeydown,
  onBeforeInput: onMarkdownBeforeInput,
  insertText: insertTextAtSelection,
} = useMarkdownTextarea(textarea, {
  onLongPaste: attachLongPaste,
  continueListsOnEnter: () => !isDesktop,
})

const voiceInput = useVoiceInput({
  textarea,
  insertText: insertTextAtSelection,
  maxLength: MAX_USER_MESSAGE_TEXT_LENGTH,
  isDesktop,
})
const openChatInputPopover = useState<'models' | 'tools' | null>(
  'chat-input:open-popover',
  () => null,
)

watch(voiceInput.isActive, (isActive) => {
  if (isActive) {
    openChatInputPopover.value = null
  }
})

const voiceCall = useVoiceCall()

watch(voiceCall.isActive, (isActive) => {
  if (isActive) {
    openChatInputPopover.value = null
  }
})

const readAloud = useReadAloud()

readAloud.bindMicrophone(computed<boolean>(() => {
  return voiceInput.isActive.value || voiceCall.isActive.value
}))

const isVoiceCallOffered = computed<boolean>(() => {
  return voiceCall.isAvailable.value
    && !voiceInput.isActive.value
    && !hasMessage.value
    && !props.displayStop
    && !props.isSending
    && !props.isClarifying
    && !props.researchJobActive
    && !isDeepResearchModel.value
})

function startVoiceCall(): void {
  voiceInput.dismissNotice()
  voiceCall.start()
}

const VOICE_SEND_GUARD_MS = 600
let voiceStoppedAt = 0

type MainButtonMode = 'send' | 'mic' | 'stop' | 'busy'

const mainButtonMode = computed<MainButtonMode>(() => {
  const status = voiceInput.status.value

  if (status === 'requesting' || status === 'finalizing') {
    return 'busy'
  }

  if (status === 'recording') {
    return 'stop'
  }

  if (voiceInput.isAvailable.value && !hasMessage.value) {
    return 'mic'
  }

  return 'send'
})

const voiceButtonLabel = computed<string>(() => {
  const model = voiceInput.resolvedModel.value
  const base = model ? `Dictate with ${model.model.name}` : 'Dictate'

  return voiceInput.isHoldSpaceEnabled.value
    ? `${base} (hold Space)`
    : base
})

const isMiniMicVisible = computed<boolean>(() => {
  return voiceInput.isAvailable.value
    && !voiceInput.isActive.value
    && !props.displayStop
    && (hasMessage.value || canShowRegenerate.value)
})

const mainButtonIcon = computed<string>(() => {
  switch (mainButtonMode.value) {
    case 'mic':
      return 'lucide:mic'
    case 'stop':
      return 'lucide:square'
    case 'busy':
      return ''
    default:
      return 'lucide:arrow-up'
  }
})

const mainButtonTitle = computed<string>(() => {
  switch (mainButtonMode.value) {
    case 'mic':
      return voiceButtonLabel.value
    case 'stop':
      return 'Stop dictation'
    case 'busy':
      return voiceInput.status.value === 'requesting'
        ? 'Waiting for microphone permission'
        : 'Finishing dictation'
    default:
      return sendButtonTitle.value
  }
})

function onMainButtonPointerdown(event: PointerEvent) {
  if (mainButtonMode.value !== 'send') {
    event.preventDefault()
  }
}

async function stopDictation() {
  voiceStoppedAt = Date.now()
  await voiceInput.stop('user')
  voiceStoppedAt = Date.now()
}

function onMainButtonClick() {
  switch (mainButtonMode.value) {
    case 'mic':
      voiceInput.start('button')

      return
    case 'stop':
      stopDictation()

      return
    case 'busy':
      return
    default:
      if (Date.now() - voiceStoppedAt < VOICE_SEND_GUARD_MS) {
        return
      }

      sendMessage()
  }
}

async function stopDictationAndSend() {
  await stopDictation()
  await sendMessage()
}

const hasMessage = computed<boolean>(() => {
  return !!input.value?.trim().length
    || hasPastedTextContent(pastedTexts.value)
    || skillInvocation.invocation.value !== null
    || builtinCommand.command.value !== null
})

const canShowRegenerate = computed<boolean>(() => {
  return !!props.displayRegenerate && !props.displayStop && !hasMessage.value
})

const exaSearchLevel = computed<ExaSearchLevel>(() => {
  return normalizeExaSearchLevel(
    prefStorage.getItem('settings_exa_search_level'),
  )
})

const selectedWebSearchProvider = computed<WebSearchSelection>(() => {
  if (tools.value.includes('web_search_brave')) {
    return 'web_search_brave'
  }

  if (tools.value.includes('web_search_exa')) {
    return 'web_search_exa'
  }

  if (tools.value.includes('web_search')) {
    return 'web_search'
  }

  return 'off'
})

const isWebSearchEnabled = computed<boolean>(() => {
  return selectedWebSearchProvider.value !== 'off'
})

const isImageGenerationEnabled = computed<boolean>(() => {
  return tools.value.includes('image_generation')
})

/**
 * Mirrors direct providers: while image generation is active (toggled by
 * the user or forced by `isImageGenerationRequired` for image-only models),
 * neither the reasoning nor the web-search section can produce a request
 * the provider would accept alongside `image_generation`, so both are
 * hidden rather than shown disabled. `isImageGenerationRequired` is checked
 * directly (not only through `isImageGenerationEnabled`) so an image-only
 * model hides both sections the same render its capability resolves,
 * rather than one flush later once the tools-forcing watcher catches up.
 */
const isImageGenerationActive = computed<boolean>(() => {
  return isImageGenerationEnabled.value || isImageGenerationRequired.value
})

const isCodeExecutionEnabled = computed<boolean>(() => {
  return tools.value.includes('code_execution')
})

const isCodeExecutionAvailable = computed<boolean>(() => {
  return isCodeExecutionSupported.value
    && codeExecutionFeature.value.active
    && !isResearchMode.value
})

const isCodeExecutionRowVisible = computed<boolean>(() => {
  return isCodeExecutionAvailable.value && !isImageGenerationActive.value
})

const isRunCodePermissionAvailable = computed<boolean>(() => {
  return codeExecutionFeature.value.active && toolApprovalsFeature.value.active
})

const runCodePermission = useRunCodePermission({ immediate: false })

watch(isRunCodePermissionAvailable, async (isAvailable) => {
  if (!isAvailable || runCodePermission.mode.value) {
    return
  }

  await runCodePermission.refresh()
}, { immediate: true })

const isRunCodeBlockedByPermission = computed<boolean>(() => {
  return isRunCodePermissionAvailable.value
    && runCodePermission.mode.value === 'blocked'
})

const canRunSkillScripts = computed<boolean>(() => {
  return skillScriptsFeature.value.active
    && isCodeExecutionRowVisible.value
    && selectedModelBillingProviderId.value === 'anthropic'
})

const isReasoningSectionVisible = computed<boolean>(() => {
  return (isReasoningSupported.value || isReasoningAlwaysOn.value)
    && !isDeepResearchModel.value
    && !isImageGenerationActive.value
})

const isWebSearchSectionVisible = computed<boolean>(() => {
  return (isWebSearchSupported.value || isToolCallingSupported.value)
    && !offTools.value.has('web-search')
    && !isResearchMode.value
    && !isImageGenerationActive.value
})

const reasoningMode = computed<ReasoningMode>(() => {
  if (isReasoningSupported.value) {
    return 'configurable'
  }

  return isReasoningAlwaysOn.value ? 'always-on' : 'none'
})

const textareaPlaceholder = computed<string>(() => {
  if (deepResearch.isOn.value) {
    return 'What should I research?'
  }

  if (isImageGenerationEnabled.value) {
    return 'Describe the image you want to create...'
  }

  return 'Type your message here...'
})

const shouldDisplayProjectPicker = computed<boolean>(() => {
  return !!(props.displayProjectPicker || props.projectContext)
})

const artifactsFeature = useFeature('artifacts')
const composerSkills = useComposerSkills()
const composerConnectors = useComposerConnectors(() => {
  return route.name === 'chats-slug' ? String(route.params.slug) : null
})
const composerBesidkaTools = useComposerBesidkaTools(() => {
  return route.name === 'chats-slug' ? String(route.params.slug) : null
})
const composerGoogleTools = useComposerGoogleTools(() => {
  return route.name === 'chats-slug' ? String(route.params.slug) : null
}, {
  enabledTools: () => tools.value,
  isToolCallingSupported: () => isToolCallingSupported.value,
})
const skillInvocation = useComposerSkillInvocation()
const builtinCommand = useComposerBuiltinCommand()
const skillPreview = useSkillPreview()
const commandPicker = useTemplateRef<{
  listId: string
  activeOptionId: string | undefined
}>('commandPicker')

const isArtifactAttachEnabled = computed<boolean>(() => {
  return artifactsFeature.value.active
    && !isResearchMode.value
    && !isOffWithFreeModel('artifacts')
})

const isSkillAttachEnabled = computed<boolean>(() => {
  return composerSkills.isVisible.value
    && !isResearchMode.value
    && !isOffWithFreeModel('skills')
})

const besidkaPickerRow = computed(() => {
  if (
    !composerBesidkaTools.isAvailable.value
    || isOffWithFreeModel('besidka-tools')
  ) {
    return null
  }

  return {
    enabled: composerBesidkaTools.isEnabled.value,
    isSaving: composerBesidkaTools.isSaving.value,
  }
})

const connectorsRegistryFeature = useFeature('connectors.registry')
const lastSentConnectorText = shallowRef<string>('')
const dismissedConnectorIds = shallowRef<ReadonlySet<string>>(new Set())

const isConnectorsEnabled = computed<boolean>(() => {
  return composerConnectors.isVisible.value
    && !isOffWithFreeModel('connectors')
    && isToolCallingSupported.value
    && !isResearchMode.value
    && !isImageGenerationEnabled.value
    && !isImageGenerationRequired.value
})

watch(message, (text) => {
  if (!text.trim() && prefilledTexts.value.length > 0) {
    prefilledTexts.value = []
  }
})

const connectorSuggestion = computed(() => {
  if (
    !isConnectorsEnabled.value
    || !composerConnectors.isLoaded.value
    || !composerConnectors.isSelectionKnown.value
    || prefilledTexts.value.length > 0
  ) {
    return null
  }

  return findMentionedConnector({
    text: message.value.trim() || lastSentConnectorText.value,
    candidates: composerConnectors.items.value.filter((item) => {
      return !item.needsConsent
    }),
    selectedIds: composerConnectors.availableIds.value,
    dismissedIds: dismissedConnectorIds.value,
  })
})

watch(() => route.path, () => {
  lastSentConnectorText.value = ''
  dismissedConnectorIds.value = new Set()
  prefilledTexts.value = []
})

async function turnOnSuggestedConnector() {
  const suggestion = connectorSuggestion.value

  if (!suggestion) {
    return
  }

  await composerConnectors.toggle(suggestion.id)
}

function dismissSuggestedConnector() {
  const suggestion = connectorSuggestion.value

  if (!suggestion) {
    return
  }

  dismissedConnectorIds.value = new Set([
    ...dismissedConnectorIds.value,
    suggestion.id,
  ])
}

const availableBuiltinCommands = useAvailableBuiltinCommands()

const commands = useComposerCommands({
  textarea,
  text: input,
  items: () => [
    ...composerSkills.items.value,
    ...composerSkills.builtinItems.value,
  ],
  isAvailable: () => isSkillAttachEnabled.value,
  builtins: () => availableBuiltinCommands.value,
  insertText: insertTextAtSelection,
})

const googleLinkRanges = computed<ComposerMirrorRange[]>(() => {
  if (!isGoogleDriveActive.value || isResearchMode.value) {
    return []
  }

  return findGoogleDriveLinkRanges(input.value).map((range) => {
    return { ...range, kind: 'google-link' as const }
  })
})

const mirrorRanges = computed<ComposerMirrorRange[]>(() => {
  const commandToken = commands.activeToken.value
  const commandRanges: ComposerMirrorRange[] = commandToken
    ? [{ start: commandToken.start, end: commandToken.end, kind: 'command' }]
    : []

  return [...commandRanges, ...googleLinkRanges.value]
})

const toolsState = computed<ChatInputToolsState>(() => {
  return {
    isNewChat: route.path === '/chats/new',
    missingWithFreeModel: missingToolLabels.value,
    webSearch: {
      visible: isWebSearchSectionVisible.value,
      selected: selectedWebSearchProvider.value,
      options: webSearchProviderOptions.value,
      isToolCallingSupported: isToolCallingSupported.value,
      exaSearchLevel: exaSearchLevel.value,
      isAutoAvailable: isAutoWebSearchAvailable.value,
      isAutoPreferred: isAutoWebSearchPreferred.value,
      modelId: selectedModelId.value,
      billingProviderId: selectedModelBillingProviderId.value,
    },
    reasoning: {
      visible: isReasoningSectionVisible.value,
      mode: reasoningMode.value,
      level: reasoning.value,
      levels: reasoningMenuLevels.value,
      canDisable: canDisableReasoningLevel.value,
      capability: reasoningCapability.value,
      defaultLevel: effectiveDefaultReasoningLevel.value,
    },
    image: {
      supported: isImageGenerationSupported.value,
      enabled: isImageGenerationEnabled.value,
      required: isImageGenerationRequired.value,
    },
    codeExecution: {
      visible: isCodeExecutionRowVisible.value,
      enabled: isCodeExecutionEnabled.value
        && !isRunCodeBlockedByPermission.value,
      blocked: isRunCodeBlockedByPermission.value,
      providerId: selectedModelBillingProviderId.value,
    },
    files: {
      visible: !isResearchMode.value,
      count: files.value.length,
    },
    artifacts: {
      visible: isArtifactAttachEnabled.value,
      attached: isArtifactAttachEnabled.value || deepResearch.isOn.value
        ? attachedArtifacts.value
        : [],
    },
    googleDrive: {
      visible: isGoogleDriveActive.value && !isResearchMode.value,
      importing: driveImportingCount.value,
      checking: isCheckingGoogleConnection.value,
    },
    skills: {
      visible: isSkillAttachEnabled.value,
      items: composerSkills.items.value,
      selected: isSkillAttachEnabled.value || deepResearch.isOn.value
        ? skillInvocation.invocation.value
        : null,
    },
    connectors: {
      visible: isConnectorsEnabled.value,
      items: composerConnectors.items.value,
      selectedIds: composerConnectors.selectedIds.value,
    },
    project: {
      visible: shouldDisplayProjectPicker.value,
      context: props.projectContext ?? null,
    },
    memory: {
      excluded: isMemoryOff.value ? null : memoryExcluded.value,
    },
    customResearch: {
      visible: deepResearch.isOffered.value,
      enabled: deepResearch.isOn.value,
      blockedReason: deepResearch.blockedReason.value,
      isKeyMissing: !deepResearch.hasSearch.value,
      preset: resolveAvailableResearchPreset(
        researchSettings.value.preset,
        maxResearchFeature.value.active,
      ),
      presets: getResearchPresetSegments(maxResearchFeature.value.active),
    },
    research: researchConfig.value,
    isDeepResearchModel: isDeepResearchModel.value,
    isResearchJobActive: !!props.researchJobActive,
    isCapabilityResolved: isModelCapabilityResolved.value,
  }
})

const tiles = computed<ChatInputTile[]>(() => {
  return buildChatInputTiles(toolsState.value)
})

const rowTiles = computed<ChatInputTile[]>(() => {
  const googleTile = buildGoogleLinkTile(
    linkSuggestions.value.length,
    isDriveBusy.value,
  )

  return googleTile ? [googleTile, ...tiles.value] : tiles.value
})

const toolsMenu = useTemplateRef<{
  open: (
    section?: ToolsSection | null,
    origin?: HTMLElement | null,
  ) => Promise<void>
}>('toolsMenu')

async function openTile(
  section: ToolsSection | null,
  origin: HTMLElement,
  id: ChatInputTileId,
) {
  if (id === GOOGLE_FILE_TILE_ID) {
    if (!isDriveBusy.value) {
      await acceptAllLinkSuggestions()
    }

    return
  }

  openToolsMenu(section, origin)
}

function openToolsMenu(
  section: ToolsSection | null,
  origin: HTMLElement,
) {
  const attachedSkill = skillInvocation.invocation.value

  if (section === 'skills' && attachedSkill) {
    skillPreview.open(attachedSkill.skillId)

    return
  }

  if (section === 'connectors') {
    openConnectorPicker()

    return
  }

  toolsMenu.value?.open(section, origin)
}

async function focusAfterTileRemoval() {
  await nextTick()

  const nextFocus = chatInputRef.value?.querySelector<HTMLElement>(
    '.js-chat-input-tile, .js-chat-input-tools-trigger',
  )

  nextFocus?.focus()
}

function removeTile(id: ChatInputTileId) {
  if (id === GOOGLE_FILE_TILE_ID) {
    dismissAllLinkSuggestions()
  } else if (id.startsWith(ARTIFACT_TILE_ID_PREFIX)) {
    const artifactId = id.slice(ARTIFACT_TILE_ID_PREFIX.length)

    attachedArtifacts.value = attachedArtifacts.value.filter((artifact) => {
      return artifact.artifactId !== artifactId
    })
  } else if (id === 'skill') {
    if (skillInvocation.invocation.value?.source === 'text') {
      commands.removeToken()
    } else {
      skillInvocation.clear()
    }
  } else if (id === 'connectors') {
    composerConnectors.clear()
  } else if (id === 'project') {
    emit('clear-project-context')
  } else if (id === 'memory') {
    memoryExcluded.value = false
  } else if (id === 'deep-research') {
    toggleDeepResearch(false)
  } else if (id === 'image') {
    if (isImageGenerationEnabled.value) {
      toggleImageGeneration()
    }
  } else if (id === 'search') {
    selectWebSearchProvider('off')
  } else if (id === 'code') {
    toggleCodeExecution(false)
  }

  focusAfterTileRemoval()
}

function saveDefaultReasoningLevel(level: ReasoningLevel) {
  setDefaultReasoningLevel(level)
}

const isChatInputVisibleOnScroll = computed<boolean>(() => {
  if (props.anyMessagesSelected) {
    return false
  }

  if (voiceInput.isActive.value || voiceCall.isActive.value) {
    return true
  }

  if (
    route.path === '/chats/new'
    || props.status !== 'ready'
    || toValue(props.messagesLength) <= 1
    || messagesContainerHeight.value < scrollContainerHeight.value
  ) {
    return true
  }

  return arrivedState.bottom
})

const isChatScrollButtonVisible = computed<boolean>(() => {
  if (isChatInputVisibleOnScroll.value) {
    return false
  } else if (
    !isChatInputVisibleOnScroll.value
    && props.anyMessagesSelected
  ) {
    return false
  }

  return !isChatInputVisibleOnScroll.value
})

watchPostEffect(() => {
  nuxtApp.callHook('chat-input:visibility-changed', isChatInputVisibleOnScroll.value)
})

function selectWebSearchProvider(option: WebSearchSelection) {
  if (isImageGenerationRequired.value) {
    return
  }

  prefStorage.setItem('settings_web_search_tool', option)
  requestPersistence()

  const withoutSearch = tools.value.filter((tool) => {
    return !isWebSearchTool(tool)
  })

  if (option === 'off') {
    tools.value = withoutSearch

    return
  }

  tools.value = [
    ...withoutSearch.filter((tool) => {
      return tool !== 'image_generation'
    }),
    option,
  ]
}

function selectExaSearchLevel(level: ExaSearchLevel) {
  prefStorage.setItem('settings_exa_search_level', level)
  requestPersistence()
}

const hasPickedReasoningLevel = shallowRef<boolean>(false)
const reasoningLevelBeforeImageGeneration = shallowRef<ReasoningLevel | null>(
  null,
)

function selectReasoningLevel(level: ReasoningLevel) {
  hasPickedReasoningLevel.value = true
  reasoning.value = level
  reasoningLevelBeforeClamp.value = null
}

/**
 * Restores the live reasoning level after image generation turns off,
 * without touching the saved default — only the explicit "Save as default"
 * toggle persists a new one. Validated
 * against the current model's capability here rather than left to the
 * separate capability watcher above, since that watcher only reacts to its
 * own tracked sources and would not re-run just because `reasoning.value`
 * changed. When the saved level had to be substituted, it is remembered in
 * `reasoningLevelBeforeClamp` so a later model switch restores it.
 */
function restoreLiveReasoningLevel(
  targetLevel: ReasoningLevel = effectiveDefaultReasoningLevel.value,
) {
  const resolvedLevel = resolveSupportedReasoningLevel(
    targetLevel,
    reasoningCapability.value,
  )

  reasoningLevelBeforeClamp.value = resolvedLevel === targetLevel
    ? null
    : targetLevel
  reasoning.value = resolvedLevel
}

/**
 * Keeps the live level on the saved default for a new chat that has no
 * level picked yet, whichever of settings and this component arrives first.
 */
watch(effectiveDefaultReasoningLevel, (_level, previousLevel) => {
  if (
    hasPickedReasoningLevel.value
    || isImageGenerationActive.value
    || toValue(props.messagesLength) > 0
  ) {
    return
  }

  const isFirstRun = previousLevel === undefined

  if (isFirstRun) {
    const unsettledSeedLevel = resolveInitialReasoningLevel(
      null,
      prefStorage.getItem('settings_reasoning_level'),
    )
    const requestedLevel = reasoningLevelBeforeClamp.value ?? reasoning.value

    if (requestedLevel !== unsettledSeedLevel) {
      return
    }
  }

  restoreLiveReasoningLevel()
}, { flush: 'post', immediate: true })

/**
 * Mirrors `restoreLiveReasoningLevel()` for web search: safe to restore
 * without a persisted-default write because it re-validates the saved
 * option against the model's current `webSearchProviderOptions` itself,
 * rather than relying on the unrelated tools-filtering watcher to catch an
 * unsupported restore later.
 */
function restoreLiveWebSearchSelection() {
  if (tools.value.some(isWebSearchTool)) {
    return
  }

  const savedOption = prefStorage.getItem('settings_web_search_tool')

  if (!isWebSearchTool(savedOption)) {
    return
  }

  const option = webSearchProviderOptions.value.find((candidate) => {
    return candidate.value === savedOption
  })

  if (!option?.enabled) {
    return
  }

  tools.value = [...tools.value, savedOption]
}

/**
 * The single place that reacts to `image_generation` entering or leaving
 * `tools` — whichever of `toggleImageGeneration()`, the required-model
 * branch above, or `selectWebSearchProvider()` caused it. Forcing reasoning
 * off is unconditional on every enabled state (also covers mounting into an
 * already-image-generation chat), while restoring only fires on an actual
 * enabled-to-disabled transition, so it never clobbers a reasoning level
 * the user picked while image generation was already off.
 */
watch(
  isImageGenerationEnabled,
  (enabled, wasEnabled) => {
    if (enabled) {
      if (wasEnabled !== true) {
        reasoningLevelBeforeImageGeneration.value
          = reasoningLevelBeforeClamp.value ?? reasoning.value
      }

      reasoning.value = 'off'

      return
    }

    if (wasEnabled !== true) {
      return
    }

    const levelBeforeImageGeneration = reasoningLevelBeforeImageGeneration.value
    const keepsChatLevel = hasPickedReasoningLevel.value
      || toValue(props.messagesLength) > 0

    restoreLiveReasoningLevel(
      keepsChatLevel
        ? levelBeforeImageGeneration ?? undefined
        : undefined,
    )
    restoreLiveWebSearchSelection()
  },
  {
    immediate: true,
    flush: 'post',
  },
)

function toggleDeepResearch(isOn: boolean) {
  deepResearch.set(isOn)

  if (isOn) {
    tools.value = tools.value.filter(tool => tool !== 'image_generation')
  }
}

function toggleImageGeneration() {
  if (isImageGenerationRequired.value) {
    return
  }

  if (!isImageGenerationEnabled.value) {
    tools.value = [
      ...tools.value.filter((tool) => {
        return !isWebSearchTool(tool) && tool !== 'code_execution'
      }),
      'image_generation',
    ]

    return
  }

  tools.value = tools.value.filter((tool) => {
    return tool !== 'image_generation'
  })
}

function toggleCodeExecution(isOn: boolean) {
  const withoutCodeExecution = stripCodeExecutionTool(tools.value)

  if (!isOn || isRunCodeBlockedByPermission.value) {
    tools.value = withoutCodeExecution

    return
  }

  tools.value = [
    ...withoutCodeExecution.filter((tool) => {
      return tool !== 'image_generation'
    }),
    'code_execution',
  ]
}

const isCodeExecutionBlocked = computed<boolean>(() => {
  const isFeatureKnownInactive = loadedFeatures.value !== null
    && !codeExecutionFeature.value.active

  return !isCodeExecutionSupported.value
    || isDeepResearchModel.value
    || isFeatureKnownInactive
    || isImageGenerationActive.value
    || isRunCodeBlockedByPermission.value
})

watch(
  [isCodeExecutionBlocked, isModelCapabilityResolved],
  ([isBlocked, isResolved]) => {
    if (!isResolved || !isBlocked || !isCodeExecutionEnabled.value) {
      return
    }

    tools.value = stripCodeExecutionTool(tools.value)
  },
  { immediate: true, flush: 'post' },
)

onMounted(async () => {
  await nextTick()

  if (
    !isWebSearchEnabled.value
    && !isImageGenerationEnabled.value
    && isWebSearchSupported.value
    && /https?:\/\//.test(input.value)
  ) {
    tools.value = [...tools.value, 'web_search']
  }
})

watch(input, (newValue) => {
  if (
    !isWebSearchEnabled.value
    && !isImageGenerationEnabled.value
    && isWebSearchSupported.value
    && /https?:\/\//.test(newValue)
  ) {
    tools.value = [...tools.value, 'web_search']
  }
})

function onFilesAttached(attachedFiles: AttachedFile[]): number {
  const existingKeys = new Set(files.value.map(file => file.storageKey))
  const incomingFiles = attachedFiles.filter(
    file => !existingKeys.has(file.storageKey),
  )
  const rejections: FileRejection[] = []
  const newFiles = incomingFiles.filter((file) => {
    const rejection = getFileRejection(file, resolveDelivery.value)

    if (rejection) {
      rejections.push(rejection)
    }

    return !rejection
  })

  for (const message of getRejectionMessages(
    rejections,
    canAttachMediaType.value,
  )) {
    useWarningMessage(message)
  }

  if (newFiles.length === 0) {
    return 0
  }

  files.value = [...files.value, ...newFiles as FileMetadata[]]

  const holdsGoogleCopy = newFiles.some((file) => {
    return file.externalSource === 'google'
  })

  if (holdsGoogleCopy && chatRouteSlug.value) {
    rememberChatGoogleData(chatRouteSlug.value, true)
  }

  return newFiles.length
}

function onFilesDetached(fileIds: string[]) {
  const idsToDetach = new Set(fileIds)

  files.value = files.value.filter(file => !idsToDetach.has(file.id))
}

function onAttachedFileReplaced(previousId: string, file: AttachedFile) {
  const isAttached = files.value.some(candidate => candidate.id === previousId)

  if (!isAttached || getFileRejection(file, resolveDelivery.value)) {
    return
  }

  const isAlreadyAttached = files.value.some((candidate) => {
    return candidate.storageKey === file.storageKey
  })

  files.value = isAlreadyAttached
    ? files.value.filter(candidate => candidate.id !== previousId)
    : files.value.map((candidate) => {
      return candidate.id === previousId ? file as FileMetadata : candidate
    })
}

const pastedTexts = usePastedTexts()
const openedPastedTextId = shallowRef<PastedText['id'] | null>(null)
const openedTextFileKey = shallowRef<FileMetadata['storageKey'] | null>(null)
const isTextModalOpen = shallowRef<boolean>(false)

const openedPastedText = computed<PastedText | null>(() => {
  return pastedTexts.value.find((pastedText) => {
    return pastedText.id === openedPastedTextId.value
  }) ?? null
})

const openedTextFile = computed<FileMetadata | null>(() => {
  return files.value.find((file) => {
    return file.storageKey === openedTextFileKey.value
  }) ?? null
})

watch(isTextModalOpen, (isOpen) => {
  if (isOpen) {
    return
  }

  openedPastedTextId.value = null
  openedTextFileKey.value = null
})

function warnAboutMessageLimit(title: string, overflow: number) {
  useWarningMessage(
    title,
    `A message can hold up to ${
      formatCharacterCount(MAX_USER_MESSAGE_TEXT_LENGTH)
    } characters and this would put it ${
      formatCharacterCount(overflow)
    } over.`,
  )
}

function attachLongPaste(text: string, snapshot: TextSnapshot) {
  if (!text.trim()) {
    return
  }

  const overflow = getMessageTextOverflow(message.value, [
    ...pastedTexts.value,
    { content: text },
  ])

  if (overflow > 0) {
    warnAboutMessageLimit('This text is too long to paste.', overflow)

    return
  }

  if (pastedTexts.value.length >= MAX_PASTED_TEXTS) {
    useWarningMessage(
      `You can attach up to ${MAX_PASTED_TEXTS} pasted texts.`,
      'The text was inserted into the message instead.',
    )
    insertTextAtSelection(text, snapshot)

    return
  }

  pastedTexts.value = [...pastedTexts.value, createPastedText(text)]
}

function openPastedText(id: PastedText['id']) {
  openedTextFileKey.value = null
  openedPastedTextId.value = id
  isTextModalOpen.value = true
}

function openTextFile(storageKey: FileMetadata['storageKey']) {
  openedPastedTextId.value = null
  openedTextFileKey.value = storageKey
  isTextModalOpen.value = true
}

function removePastedText(id: PastedText['id']) {
  pastedTexts.value = pastedTexts.value.filter((pastedText) => {
    return pastedText.id !== id
  })
}

function savePastedText(content: string) {
  const id = openedPastedTextId.value

  const editedPastedTexts = pastedTexts.value.map((pastedText) => {
    return pastedText.id === id ? { ...pastedText, content } : pastedText
  })
  const overflow = getMessageTextOverflow(message.value, editedPastedTexts)

  if (overflow > 0) {
    warnAboutMessageLimit('These edits make the message too long.', overflow)

    return
  }

  pastedTexts.value = editedPastedTexts
  isTextModalOpen.value = false
}

async function insertPastedText(content: string) {
  const id = openedPastedTextId.value

  isTextModalOpen.value = false

  if (id) {
    removePastedText(id)
  }

  await nextTick()
  textarea.value?.focus()
  insertTextAtSelection(content)
}

function onTextareaBeforeInput(event: InputEvent) {
  if (commands.onBeforeInput(event)) {
    return
  }

  onMarkdownBeforeInput(event)
}

function onTextareaFocus() {
  onKeyboardFocus()
  commands.refresh()
}

function onTextareaBlur() {
  onKeyboardBlur()
  commands.reset()
  voiceInput.onTextareaBlur()
}

function onTextareaKeydown(event: KeyboardEvent) {
  if (onVoiceInputKeydown(event)) {
    return
  }

  if (commands.onKeydown(event) || onMarkdownKeydown(event)) {
    return
  }

  const hasModifier = event.shiftKey
    || event.ctrlKey
    || event.metaKey
    || event.altKey

  const key = event.key?.toLowerCase()

  if (key !== 'enter' || isImeEvent(event) || hasModifier) {
    return
  }

  handleEnter(event)
}

/**
 * While dictating, Esc cancels the recording and Enter (desktop) stops it,
 * waits for the last phrase and sends. Otherwise Space may start a
 * hold-to-talk recording.
 */
function onVoiceInputKeydown(event: KeyboardEvent): boolean {
  if (voiceInput.onTextareaKeydown(event)) {
    return true
  }

  if (!voiceInput.isActive.value) {
    return false
  }

  if (event.key === 'Escape') {
    event.preventDefault()
    voiceInput.cancel()

    return true
  }

  const hasModifier = event.shiftKey
    || event.ctrlKey
    || event.metaKey
    || event.altKey

  if (
    event.key === 'Enter'
    && isDesktop
    && !hasModifier
    && !isImeEvent(event)
  ) {
    event.preventDefault()
    stopDictationAndSend()

    return true
  }

  return false
}

function handleEnter(event: KeyboardEvent) {
  if (!isDesktop) {
    return
  }

  event.preventDefault()
  sendMessage()
}

const isSendingMessage = shallowRef<boolean>(false)
const STOP_AFTER_SEND_GUARD_MS = 600
let lastSentAt = 0

/**
 * Stop takes the place of Send as soon as a message goes out, so the second
 * click of a fast double click on Send landed on Stop and dropped the
 * message before it reached the server (BES-566). A Stop click that soon
 * after a send is ignored.
 */
function onStopClick() {
  if (Date.now() - lastSentAt < STOP_AFTER_SEND_GUARD_MS) {
    return
  }

  props.stop()
}

const hasResearchAttachment = computed<boolean>(() => {
  return files.value.length > 0
    || attachedArtifacts.value.length > 0
    || skillInvocation.invocation.value !== null
})

/**
 * Sends the composer once per press. The checks below wait for link
 * detection and the transfer consent, and a second Enter or click in that
 * time used to send the same message again after the first one had cleared
 * the field, which posted a user message with no parts (BES-566).
 */
async function sendMessage() {
  if (isSendingMessage.value) {
    return
  }

  isSendingMessage.value = true

  try {
    await sendComposerMessage()
  } finally {
    isSendingMessage.value = false
  }
}

async function sendComposerMessage() {
  await voiceInput.finalize()

  if (!hasMessage.value) {
    return useWarningMessage('Please enter a message before sending.')
  }

  if (props.isSending) {
    return useWarningMessage(SENDING_REASON)
  }

  if (props.isClarifying) {
    return useWarningMessage(
      'Please wait for the research questions to finish loading.',
    )
  }

  if (props.isResearchSetupOpen) {
    return useWarningMessage('Start or cancel the open research first.')
  }

  if (builtinCommand.command.value !== null) {
    return sendBuiltinCommand()
  }

  if (deepResearch.isOn.value && hasResearchAttachment.value) {
    return useWarningMessage(
      'Deep research works from text only. Remove the attachments first.',
    )
  }

  if (isSelectedModelUnavailable.value) {
    return warnAboutUnavailableModel()
  }

  if (isSelectedModelKeyless.value) {
    return warnAboutMissingKey()
  }

  await detectLinks(message.value)

  if (isDriveBusy.value) {
    return useWarningMessage(GOOGLE_DRIVE_BUSY_REASON)
  }

  const blockedFileMessages = getBlockedFileMessages(
    files.value,
    resolveDelivery.value,
    resolveDeliveryWithRunCode.value,
    canAttachMediaType.value,
  )

  if (blockedFileMessages.length > 0) {
    for (const blockedFileMessage of blockedFileMessages) {
      useWarningMessage(blockedFileMessage)
    }

    return
  }

  if (props.researchJobActive) {
    return useWarningMessage('Research in progress — please wait.')
  }

  const overflow = getMessageTextOverflow(message.value, pastedTexts.value)

  if (overflow > 0) {
    return useErrorMessage(
      'Message is too long',
      `The limit is ${
        formatCharacterCount(MAX_USER_MESSAGE_TEXT_LENGTH)
      } characters and this message is ${
        formatCharacterCount(overflow)
      } over it. Shorten the text or remove a pasted text.`,
    )
  }

  if (!await ensureSendConsent(selectedTransferProviderId.value)) {
    return
  }

  if (!hasMessage.value) {
    return
  }

  lastSentConnectorText.value = prefilledTexts.value.length > 0
    ? ''
    : commands.stripFromText(message.value)
  prefilledTexts.value = []

  const text = joinMessageWithPastedTexts(
    commands.stripFromText(message.value),
    pastedTexts.value,
  )

  message.value = text
  lastSentAt = Date.now()
  dismissChatModelNotice()
  emit('submit')
  message.value = ''
  files.value = []
  attachedArtifacts.value = []
  skillInvocation.clear()
  builtinCommand.clear()
  pastedTexts.value = []
  nuxtApp.callHook('chat:submit', { text })
}

/**
 * A built-in command (`/cost`, `/stats`, `/debug`) is answered by Besidka
 * without a model, so none of the model checks apply: no key, no transfer
 * consent, no file rules. Attachments are refused, because the command
 * would drop them.
 */
function sendBuiltinCommand() {
  const command = builtinCommand.command.value

  if (
    files.value.length > 0
    || attachedArtifacts.value.length > 0
    || hasPastedTextContent(pastedTexts.value)
  ) {
    return useWarningMessage(
      `/${command} runs on its own. Remove the attachments first.`,
    )
  }

  const text = commands.stripFromText(message.value)

  lastSentConnectorText.value = ''
  prefilledTexts.value = []
  message.value = text
  emit('submit')
  message.value = ''
  skillInvocation.clear()
  builtinCommand.clear()
  nuxtApp.callHook('chat:submit', { text })
}

const isSkillPickerMounted = shallowRef<boolean>(false)
const isSkillPickerOpen = shallowRef<boolean>(false)

function openSkillPicker() {
  if (!isSkillAttachEnabled.value) {
    return
  }

  isSkillPickerMounted.value = true
  isSkillPickerOpen.value = true
}

function onSkillSelected(item: ComposerSkillItem) {
  if (!isSkillAttachEnabled.value) {
    return
  }

  builtinCommand.clear()
  skillInvocation.set({
    skillId: item.id,
    name: item.name,
    version: item.version,
  }, 'menu')
}

watch(isSkillAttachEnabled, (isEnabled) => {
  if (isEnabled) {
    return
  }

  isSkillPickerOpen.value = false
  skillInvocation.clear()
})

onUnmounted(() => {
  deepResearch.clear()
  skillInvocation.clear()
  builtinCommand.clear()
})

const isConnectorPickerMounted = shallowRef<boolean>(false)
const isConnectorPickerOpen = shallowRef<boolean>(false)

function openConnectorPicker() {
  if (!isConnectorsEnabled.value) {
    return
  }

  isConnectorPickerMounted.value = true
  isConnectorPickerOpen.value = true
  composerConnectors.refresh()
  composerGoogleTools.refresh()
}

async function chooseVoiceModel() {
  voiceInput.dismissNotice()

  await nuxtApp.callHook('chat-input:open-model-picker', { voice: true })
}

async function chooseAnotherModel() {
  isConnectorPickerOpen.value = false

  await nextTick()
  await nuxtApp.callHook('chat-input:open-model-picker')
}

watch(isConnectorsEnabled, (isEnabled) => {
  if (!isEnabled) {
    isConnectorPickerOpen.value = false
  }
})

const isArtifactPickerMounted = shallowRef<boolean>(false)
const isArtifactPickerOpen = shallowRef<boolean>(false)

function openArtifactPicker() {
  if (!isArtifactAttachEnabled.value) {
    return
  }

  isArtifactPickerMounted.value = true
  isArtifactPickerOpen.value = true
}

function attachArtifact(artifact: AttachedArtifact): boolean {
  if (!isArtifactAttachEnabled.value) {
    return false
  }

  const isAlreadyAttached = attachedArtifacts.value.some((attached) => {
    return attached.artifactId === artifact.artifactId
  })

  if (isAlreadyAttached) {
    return true
  }

  if (attachedArtifacts.value.length >= ARTIFACT_ATTACHMENTS_MAX) {
    useWarningMessage(
      `You can attach up to ${ARTIFACT_ATTACHMENTS_MAX} artifacts.`,
      'Remove one to attach another.',
    )

    return false
  }

  attachedArtifacts.value = [...attachedArtifacts.value, {
    artifactId: artifact.artifactId,
    version: artifact.version,
    kind: artifact.kind,
    title: artifact.title,
  }]

  return true
}

function onArtifactPicked(artifact: ArtifactSummary) {
  attachArtifact({
    artifactId: artifact.id,
    version: artifact.currentVersion,
    kind: artifact.kind,
    title: artifact.title,
  })
}

watch(isArtifactAttachEnabled, (isEnabled) => {
  if (isEnabled) {
    return
  }

  isArtifactPickerOpen.value = false

  if (attachedArtifacts.value.length > 0) {
    attachedArtifacts.value = []
  }
})

watch(
  [pendingArtifact, isArtifactAttachEnabled],
  ([artifact, isEnabled]) => {
    if (!artifact || !isEnabled) {
      return
    }

    pendingArtifact.value = null
    attachArtifact(artifact)
  },
  { immediate: true },
)

const filesModalRef = useTemplateRef<
  InstanceType<typeof LazyChatInputFilesModal>
>('filesModalRef')

const attachedIds = computed<Set<FileMetadata['id']>>(() => {
  return new Set(files.value.map(file => file.id))
})

function openFilesModal(tab: 'select' | 'upload', source?: FileSourceFilter) {
  filesModalRef.value?.open(tab, source)
}

const { pendingOpen, clearPendingOpen } = useFilesModalHandoff()

watch([pendingOpen, filesModalRef], () => {
  if (!pendingOpen.value || !filesModalRef.value) {
    return
  }

  if (pendingOpen.value.targetPath !== route.path) {
    return
  }

  filesModalRef.value.open(pendingOpen.value.tab, pendingOpen.value.source)
  clearPendingOpen()
}, { immediate: true, flush: 'post' })

const chatInputRef = useTemplateRef<HTMLDivElement>('chatInputRef')
const { height: chatInputHeight } = useElementSize(chatInputRef)
const isSentHeightOnMounted = shallowRef<boolean>(false)

watch(chatInputHeight, (newHeight) => {
  if (input.value) {
    if (!isSentHeightOnMounted.value) {
      isSentHeightOnMounted.value = true

      nuxtApp.callHook('chat-input:height', newHeight)
      nuxtApp.callHook('chat:scroll-to-bottom')

      return
    }

    nuxtApp.callHook('chat-input:height', newHeight, { isDraftTyped: true })

    return
  }

  isSentHeightOnMounted.value = true

  nuxtApp.callHook('chat-input:height', newHeight)
}, { flush: 'post' })

watch(isKeyboardOpen, async () => {
  await nextTick()

  const measuredHeight = chatInputRef.value?.offsetHeight

  if (measuredHeight) {
    nuxtApp.callHook('chat-input:height', measuredHeight)
  }
}, { flush: 'post' })

watch(() => tiles.value.length > 0, async () => {
  if (!input.value) {
    return
  }

  await nextTick()

  const measuredHeight = chatInputRef.value?.offsetHeight

  if (measuredHeight) {
    nuxtApp.callHook('chat-input:height', measuredHeight)
  }
}, { flush: 'post' })

onUnmounted(() => {
  if (blurTimeout.value) {
    clearTimeout(blurTimeout.value)
  }
})

onStartTyping(() => {
  nuxtApp.callHook('chat:scroll-to-bottom')
  textarea.value?.focus()
})

function onPaste(event: ClipboardEvent) {
  const isBlockingModalOpen = textarea.value
    ? isBlockedByOpenDialog(textarea.value)
    : !!document.querySelector('dialog[open]')

  if (isBlockingModalOpen) {
    return
  }

  const items = event.clipboardData?.items

  if (!items) {
    return
  }

  const imageFiles: File[] = []

  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()

      if (file) {
        imageFiles.push(file)
      }
    }
  }

  if (imageFiles.length > 0) {
    event.preventDefault()
    uploadFiles(imageFiles)
  }
}

onMounted(() => {
  if (!isDesktop) {
    return
  }

  document.addEventListener('paste', onPaste)
})

onUnmounted(() => {
  if (!isDesktop) {
    return
  }

  document.removeEventListener('paste', onPaste)
})
</script>
