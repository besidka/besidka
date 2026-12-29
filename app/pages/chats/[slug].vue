<template>
  <div
    ref="scrollContainerRef"
    class="
      js-chat-scroll-container
      overflow-y-auto overflow-x-hidden z-10
      flex-1
      pb-[var(--sab)]
      [-webkit-overflow-scrolling:touch]
      mask-linear-1 mask-linear-from-base-100
      mask-linear-to-base-100
    "
    :class="{ 'pt-[var(--sat)]': !isNoticeBannerVisible }"
    :style="{ marginTop: `${hiddenTopHeight}px` }"
  >
    <ChatContainer class="!gap-0">
      <SpaceKeysNotice class="mb-3" />
      <UiSidePanelDemoCard v-if="isSidePanelDemoVisible" />
      <ChatProjectInstructions
        v-if="projectInstructionsText || projectMemoryText"
        :project-id="projectContext?.id || null"
        :project-name="projectContext?.name || 'Project'"
        :instructions="projectInstructionsText"
        :memory="projectMemoryText"
      />
      <ClientOnly>
        <template #fallback>
          <div
            :class="{
              'mt-3': projectInstructionsText || projectMemoryText,
            }"
          >
            <ChatSkeleton :messages-length="chatSdk.messages.length" />
          </div>
        </template>
      </ClientOnly>
      <div
        v-for="(m, messageIndex) in chatSdk.messages"
        :key="`message-${m.id}`"
        ref="messagesDomRefs"
        :data-role="m.role"
        :data-message-id="m.id"
        :data-hide-content="shouldDisplayMessage(m.id)
          || (isLastAssistantMessage(messageIndex)
            && shouldRenderPendingImageGenerationInline)
          ? undefined
          : true
        "
        class="
          relative
          [&[data-hide-content=true]]:hidden
          mt-3 first:mt-0
        "
        :class="{
          'opacity-0 pointer-events-none': hideMessages,
        }"
      >
        <ChatMessage
          :role="m.role"
          :message-id="m.id"
          :is-selected="selectedMessageId === m.id"
          :any-selected="selectedMessageId !== null"
          :class="{
            'chat-message--fit-content': shouldFitMessageContent(m)
              || (isLastAssistantMessage(messageIndex)
                && shouldRenderPendingImageGenerationInline
                && !shouldDisplayMessage(m.id)),
          }"
          @select="onMessageSelect"
        >
          <ChatFiles
            :message="m"
            can-save-to-drive
            exclude-office-outputs
          />
          <ChatDriveFiles :message="m" />
          <ChatSkillInvocation
            v-if="m.role === 'user'"
            :message="m"
          />
          <ChatArtifactAttachments
            v-if="isArtifactsActive && m.role === 'user'"
            :message="m"
          />
          <ChatOmittedContextFiles
            v-if="m.role === 'assistant'"
            :message="m"
          />
          <ChatKnowledgeNotice
            v-if="m.role === 'assistant'"
            :message="m"
          />
          <ChatConnectorsNotice
            v-if="m.role === 'assistant'"
            :message="m"
            :consent-connectors="connectorConsentItems.get(m.id)"
          />
          <ChatGoogleToolsWithheld
            v-if="m.role === 'assistant'"
            :message="m"
          />
          <ChatDeepResearchMeta
            v-if="hasResearchMetaPart(m)"
            :message="m"
          />
          <ChatReasoning
            :message="m"
            :reasoning-level="getMessageReasoning(m, messageIndex)"
            v-bind="getReasoningLiveProps(
              isLastAssistantMessage(messageIndex),
              chatSdk.status,
              isTurnThinkingHeld,
            )"
            :turn-started-at="currentTurnStartedAt"
            :reasoning-accumulated-ms="currentTurnReasoningAccumulatedMs"
            :reasoning-segment-started-at="currentReasoningSegmentStartedAt"
          />
          <div
            v-for="(part, index) in getRenderedMessageParts(m)"
            :key="`message-${m.id}-${getRenderedPartKey(m, index)}`"
            :class="{
              'opacity-0': chatSdk.status === 'streaming'
                && isLastUserMessage(messageIndex)
                && waitingForDimensions,
              '[--block-space:1rem]':
                getMessageRenderModel(m).textContinuations[index],
            }"
          >
            <ChatGeneratedImageCarousel
              v-if="getImageCarousel(m, part)"
              :parts="getImageCarousel(m, part) ?? []"
              :message-role="m.role"
              :gallery="getMessageRenderModel(m).gallery"
              can-save-to-drive
            />
            <ChatGeneratedImage
              v-else-if="shouldRenderGenerateImageToolPart(m, part)
                || isAssistantGeneratedImageFilePart(m, part)
              "
              :message-role="m.role"
              :part="part"
              :gallery="getMessageRenderModel(m).gallery"
              can-save-to-drive
            />
            <ChatArtifactCard
              v-else-if="isArtifactsActive && isArtifactMessagePart(part)"
              :part="part"
              source="owner"
              :chat-id="artifactChatId"
            />
            <ChatDocument
              v-else-if="isDocumentPart(part)"
              :part="part"
              :is-streaming="isLastAssistantMessage(messageIndex)
                && ['submitted', 'streaming'].includes(chatSdk.status)
              "
              :model-id="getMessageModelId(m)"
            />
            <ChatGoogleFile
              v-else-if="isGoogleCreatedFilePart(part)"
              :part="part"
            />
            <div
              v-else-if="isChatErrorTextPart(part)"
              class="chat-markdown"
            >
              <ChatErrorCard
                :error="part.error"
                :actionable="isLastAssistantMessage(messageIndex)"
              />
            </div>
            <div
              v-else-if="isPersistedFailureTextPart(m, part)"
              class="chat-markdown"
            >
              <ChatErrorCard
                :error="getPersistedFailureErrorPayload(m, part)"
              />
            </div>
            <ChatMarkdownSource
              v-else-if="part.type === 'text'"
              :key="`mdc-${m.id}-part-${index}`"
              :source="m.role === 'user'
                ? part.text
                : getAssistantDisplayText(m, part)
              "
              :streaming="isLastAssistantMessage(messageIndex)
                && ['submitted', 'streaming'].includes(chatSdk.status)
              "
            >
              <MDCCached
                :value="m.role === 'user'
                  ? part.text
                  : getAssistantDisplayText(m, part)
                "
                :cache-key="isLastAssistantMessage(messageIndex)
                  ? `mdc-${m.id}-part-${index}-${chatSdk.status}`
                  : `mdc-${m.id}-part-${index}`
                "
                :components="messageComponents"
                :parser-options="getParserOptions(m.role)"
                class="chat-markdown js-message-text"
                :class="{ 'research-report': hasResearchMetaPart(m) }"
                :unwrap="getUnwrap(m.role)"
              />
            </ChatMarkdownSource>
          </div>
          <ChatGeneratedImage
            v-if="isLastAssistantMessage(messageIndex)
              && shouldRenderPendingImageGenerationInline
            "
            message-role="assistant"
            :part="pendingGenerateImagePart"
          />
          <ChatGeneratedImage
            v-else-if="isLastAssistantMessage(messageIndex)
              && shouldRenderGatewayImageGenerationFailure
            "
            message-role="assistant"
            :part="gatewayImageGenerationFailurePart"
          />
          <ChatOfficeOutputFiles
            v-if="m.role === 'assistant'"
            :message="m"
          />
          <ChatCodeExecutionSavingFiles
            v-if="m.role === 'assistant'
              && isLastAssistantMessage(messageIndex)
              && ['submitted', 'streaming'].includes(chatSdk.status)
            "
            :message="m"
          />
          <ChatCodeExecutionSkippedFiles
            v-if="m.role === 'assistant'"
            :message="m"
          />
          <ChatUrlSources
            v-if="hasVisibleTextPart(m)"
            :message="m"
          />
          <ChatResearchExport
            v-if="hasResearchMetaPart(m)"
            :message="m"
          />
          <ChatAutoWebSearchChip
            v-if="m.role === 'assistant'"
            :message="m"
          />
          <ChatToolRounds
            v-if="m.role === 'assistant'"
            :message="m"
            :is-last="isLastAssistantMessage(messageIndex)"
          />
          <ChatReplyStopped
            v-if="m.role === 'assistant'"
            :message="m"
          />
        </ChatMessage>
        <ChatToolApprovalBubble
          v-if="isLastAssistantMessage(messageIndex)"
          :message="m"
          :any-selected="selectedMessageId !== null"
        />
      </div>
      <ChatMessage
        v-if="pendingClarification"
        role="user"
        data-testid="research-clarify-topic"
        class="mt-3 js-research-turn-anchor"
      >
        <p class="chat-markdown">
          {{ pendingResearchTopic }}
        </p>
      </ChatMessage>
      <ChatDeepResearchClarify
        v-if="pendingClarification"
        class="mt-3"
        :clarification="pendingClarification"
        @submit="submitResearchClarification"
        @skip="() => submitResearchClarification([])"
      />
      <ChatDeepResearchSetup
        v-if="customResearch.isOpen.value"
        :topic="customResearch.topic.value"
        :chat-slug="chatSlug"
        :clarification="customResearch.clarification.value"
        :answers="customResearch.answers.value"
        :is-clarifying="customResearch.isClarifying.value"
        :last-options="customResearch.lastOptions.value"
        :reasoning="reasoning"
        item-class="mt-3"
        @answer="customResearch.submitAnswers"
        @start="startCustomResearch"
        @cancel="cancelCustomResearch"
      />
      <ChatDeepResearchPending
        v-if="currentResearchJob && currentResearchJob.status !== 'completed'
          && !(currentResearchJob.status === 'cancelled'
            && (pendingClarification || isClarifying
              || customResearch.isOpen.value))"
        class="mt-3"
        :job="currentResearchJob"
        :elapsed-ms="researchElapsedMs"
        :checking="researchStatusChecking"
        :recent-steps="researchRecentSteps"
        @cancel="cancelResearchJob"
        @stop="stopResearchJob"
        @retry="onResearchRetry"
        @dismiss="dismissResearchJob"
      />
      <ChatMessage
        v-if="shouldRenderPendingImageGeneration"
        role="assistant"
        class="chat-message--fit-content mt-3"
      >
        <ChatGeneratedImage
          message-role="assistant"
          :part="pendingGenerateImagePart"
        />
      </ChatMessage>
      <LazyChatLoader
        :show="(isLoading && !hasImageGenerationProgress) || isClarifying
          || waitingLoaderSince > 0"
        :waiting-since="waitingLoaderSince"
        @cancel="cancelWaiting"
      />
      <div ref="messagesEndRef" />
    </ChatContainer>
    <div :style="{ height: `${spacerHeight}px` }" />
  </div>
  <ChatInput
    v-model:message="input"
    v-model:files="files"
    v-model:attached-artifacts="attachedArtifacts"
    v-model:tools="tools"
    v-model:reasoning="reasoning"
    display-project-picker
    :is-clarifying="isClarifying"
    :research-job-active="isResearchJobActive"
    :is-research-setup-open="customResearch.isOpen.value"
    :project-context="projectContext"
    :messages-length="chatSdk.messages.length"
    :stopped="isStopped"
    :stop="stop"
    :regenerate="onChatRegenerate"
    :display-regenerate="displayRegenerate"
    :display-stop="displayStop"
    :status="chatSdk.status"
    :any-messages-selected="selectedMessageId !== null"
    @clear-project-context="clearProjectContext"
    @open-project-picker="openProjectPicker"
    @submit="onChatSubmit"
  />

  <LazyChatInputProjectPicker
    ref="projectPickerRef"
    @submit="onProjectPickerSubmit"
  />

  <ClientOnly>
    <LazyChatContextMenu
      v-if="selectedMessageId"
      :key="selectedMessageId"
      :message-id="selectedMessageId"
      :anchor-el="selectedAnchorEl"
      :info="selectedMessageInfo"
      :pointer="selectedPointer"
      :copy-text="selectedMessageCopyText"
      :show-delete="canDeleteSelectedMessage"
      :show-read-aloud="canReadSelectedMessage"
      :is-reading-aloud="readAloud.isReadingMessage(selectedMessageId)"
      :show-add-to-project-memory="canAddToProjectMemory"
      @branch="branchFromMessage"
      @delete="deleteMessage"
      @read-aloud="readMessageAloud"
      @add-to-project-memory="addToProjectMemory"
      @close="clearMessageSelection"
    />
    <LazyProjectsSharedMemoryEditor
      v-if="projectContext && artifactChatId"
      v-model:open="isSharedMemoryOpen"
      :project-id="projectContext.id"
      :project-name="projectContext.name"
      :initial-values="sharedMemoryDraft"
      :source-chat-id="artifactChatId"
    />
  </ClientOnly>
</template>
<script setup lang="ts">
import type { FileUIPart, TextUIPart, UIMessage } from 'ai'
import type { ChatMessageMetadata } from '#shared/types/message-usage.d'
import type { Project } from '#shared/types/projects.d'
import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import { parseError } from 'evlog'
import { hasProjectRole } from '#shared/utils/project-sharing'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'
import { getFirstConnectorConsentItems } from '#shared/utils/connectors-consent'
import type { ConnectorConsentItem } from '#shared/utils/connectors-consent'
import {
  isChatTestErrorId,
  isChatTestScenario,
} from '#shared/utils/chat-test-errors'
import {
  hasVisibleTextPart,
  resolveMessageMenuInfo,
} from '#shared/utils/message-metadata'
import {
  getPersistedFailureErrorPayload,
  isPersistedFailureTextPart,
} from '~/utils/chat-failure-notice'
import {
  getDisplayMessageParts,
  isAssistantGeneratedImageFilePart,
  groupGeneratedImageParts,
  shouldRenderGenerateImageToolPart,
} from '~/utils/generated-images'
import { getTextContinuations } from '~/utils/message-part-spacing'
import {
  getRenderedPartKeys,
  isArtifactMessagePart,
  isGoogleCreatedFilePart,
  orderOutputCardPartsLast,
} from '~/utils/artifact-parts'
import {
  getOfficeOutputFiles,
  hasSandboxReference,
  resolveSandboxFileLinks,
} from '~/utils/office-output-files'

definePageMeta({
  layout: 'chat',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'New Chat',
  robots: 'noindex, nofollow',
})

const route = useRoute('chats-slug')
const isE2eTestHooksEnabled = useRuntimeConfig().public.e2eTestHooksEnabled

const artifactsFeature = useFeature('artifacts')

const isArtifactsActive = computed<boolean>(() => {
  return artifactsFeature.value.active
})

const isSidePanelDemoVisible = computed<boolean>(() => {
  return isSidePanelDemoEnabled(route.query)
})

const isTestChat = computed<boolean>(() => {
  return (import.meta.dev || isE2eTestHooksEnabled)
    && route.path === '/chats/test'
})

const key = computed<string>(() => {
  if (!isTestChat.value) {
    return `chat-${route.params.slug}`
  }

  return `test-chat-${route.query.scenario}-${route.query.messages || 1}-${route.query.effort || 'medium'}-${route.query.error || 'none'}`
})

const query = computed(() => {
  if (!isTestChat.value) {
    return {
      scenario: undefined,
      messages: undefined,
      effort: undefined,
      error: undefined,
    }
  }

  let scenario = route.query.scenario as string
  let effort = route.query.effort as string
  const error = (
    typeof route.query.error === 'string'
    && isChatTestErrorId(route.query.error)
  )
    ? route.query.error
    : undefined

  if (!isChatTestScenario(scenario)) {
    scenario = 'short'
  }

  if (!['low', 'medium', 'high', 'off'].includes(effort)) {
    effort = 'medium'
  }

  return {
    scenario,
    messages: route.query.messages as string || '1',
    effort,
    error,
  }
})

const { data: chat, error: chatError } = await useFetch<Chat>(
  () => `/api/v1/chats/${isTestChat.value ? 'test' : route.params.slug}`,
  {
    key,
    cache: 'force-cache',
    query,
  },
)

if (chatError.value) {
  throw createError({
    statusCode: chatError.value.status || 500,
    statusMessage:
      chatError.value.statusMessage
      || 'An error occurred while fetching the chat',
    data: chatError.value,
  })
}

if (!chat.value) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Chat not found',
  })
}

await useSpace().followSpace(chat.value.organizationId)

useSeoMeta({
  title: chat.value.title || 'Untitled Chat',
})

const { rememberChatMemoryExcluded } = useChatMemoryExclusion()

rememberChatMemoryExcluded(chat.value.slug, chat.value.memoryExcluded)

const {
  isChatHoldingGoogleData,
  rememberChatGoogleData,
} = useChatGoogleData()

rememberChatGoogleData(chat.value.slug, chat.value.holdsGoogleData)

const chatSlug = chat.value.slug
const attachmentsHandOff = useComposerAttachmentsHandOff()
const skillInvocation = useComposerSkillInvocation()
const builtinCommand = useComposerBuiltinCommand()

useOpenChatModel(chat.value.slug, chat.value.messages)

const projectId = shallowRef<string | null>(chat.value.projectId ?? null)

const artifactChatId = computed<string>(() => {
  return chat.value?.id ? String(chat.value.id) : ''
})
const projectContext = shallowRef<{ id: string, name: string } | null>(
  projectId.value
    ? {
      id: projectId.value,
      name: 'Project',
    }
    : null,
)

const {
  chatSdk,
  input,
  submit,
  tools,
  isLoading,
  isStopped,
  stop,
  regenerate,
  displayRegenerate,
  displayStop,
  waitingLoaderSince,
  cancelWaiting,
  reasoning,
  getMessageReasoning,
  isLastUserMessage,
  isLastAssistantMessage,
  shouldDisplayMessage,
  files,
  attachedArtifacts,
  currentTurnStartedAt,
  currentTurnReasoningAccumulatedMs,
  currentReasoningSegmentStartedAt,
  isTurnThinkingHeld,
  pendingClarification,
  pendingResearchTopic,
  isClarifying,
  submitResearchClarification,
  customResearch,
  startCustomResearch,
  cancelCustomResearch,
  currentResearchJob,
  researchElapsedMs,
  researchStatusChecking,
  researchRecentSteps,
  isResearchJobActive,
  cancelResearchJob,
  stopResearchJob,
  seedActiveResearchJob,
  dismissResearchJob,
} = useChat(toValue(chat.value))

useOfficeOutputFilesLoader(
  () => chatSdk.messages,
  () => ['submitted', 'streaming'].includes(chatSdk.status),
)

const { isImageGenerationRequired } = useChatInput()
const { selection: userModelSelection } = useUserModel()

const isImageGenerationTurnPending = shallowRef<boolean>(false)
const isGatewaySendTurnPending = shallowRef<boolean>(false)

function captureImageGenerationTurnPending(): void {
  isImageGenerationTurnPending.value = tools.value.includes(
    'image_generation',
  ) || isImageGenerationRequired.value
  isGatewaySendTurnPending.value
    = userModelSelection.value.source === 'gateway'
}

// The first turn of a chat created straight from /chats/new never goes
// through onChatSubmit — useChat()'s mount-time auto-regenerate resumes it
// directly (chat.ts's shouldRecoverGeneration check) — so the flags above
// must also be captured up front for that resumed turn, otherwise the
// pending image card never renders and the generic loader shows instead.
if (shouldRecoverGeneration(chat.value.messages)) {
  captureImageGenerationTurnPending()
}

function onChatSubmit(): void {
  captureImageGenerationTurnPending()
  submit()
}

function onChatRegenerate(): void {
  captureImageGenerationTurnPending()
  regenerate()
}

watch(() => route.params.slug, () => {
  isImageGenerationTurnPending.value = false
  isGatewaySendTurnPending.value = false
})

const {
  hasImageGenerationProgress,
  shouldRenderPendingImageGeneration,
  shouldRenderPendingImageGenerationInline,
  shouldRenderGatewayImageGenerationFailure,
  isImageGenerationSkeletonVisible,
  shouldFitMessageContent,
} = useChatImageUi(() => chatSdk.messages, {
  isImageGenerationTurnPending: () => isImageGenerationTurnPending.value,
  isGatewaySendTurnPending: () => isGatewaySendTurnPending.value,
  isTurnStopped: () => isStopped.value,
  isTurnActive: () => ['submitted', 'streaming'].includes(chatSdk.status),
})

seedActiveResearchJob(
  chat.value.activeResearchJob ?? null,
)

const deepResearch = useComposerDeepResearch()

function onResearchRetry(): void {
  const job = currentResearchJob.value
  const isCustom = job?.custom !== undefined
  const question = getResearchQuestion(chatSdk.messages, job?.userMessageId)

  dismissResearchJob()

  if (isCustom) {
    deepResearch.set(true)
  }

  if (question) {
    input.value = question
  }
}

const {
  messageComponents,
  getUnwrap,
  getParserOptions,
} = useChatFormat()
const hideMessages = shallowRef<boolean>(true)

const scrollContainerRef = ref<HTMLDivElement | null>(null)
const isNoticeBannerVisible = useNoticeBannerVisibility()
const messagesEndRef = ref<HTMLDivElement | null>(null)

const nuxtApp = useNuxtApp()
const messagesDomRefs = useTemplateRef<HTMLDivElement[]>('messagesDomRefs')

interface ProjectPickerInstance {
  open: (projectId: string | null) => void
}

interface ProjectDetails {
  id: string
  name: string
  instructions: string | null
  memory: string | null
  memoryStatus: 'idle' | 'stale' | 'refreshing' | 'ready' | 'failed' | 'unavailable' | 'disabled'
}

const projectPickerRef = shallowRef<ProjectPickerInstance | null>(null)
const projectInstructions = shallowRef<string | null | undefined>(undefined)
const projectMemory = shallowRef<string | null>(null)
const canEditSharedProject = shallowRef<boolean>(false)
const projectMemoryStatus = shallowRef<ProjectDetails['memoryStatus']>('idle')

const projectInstructionsText = computed(() => {
  const instructions = projectInstructions.value?.trim()

  return instructions || null
})

const projectMemoryText = computed(() => {
  if (projectMemoryStatus.value === 'disabled') {
    return null
  }

  const memory = projectMemory.value?.trim()

  return memory || null
})

async function fetchProjectContext(nextProjectId: string) {
  return await useRequestFetch()(`/api/v1/projects/${nextProjectId}`)
}

async function syncProjectContext(
  nextProjectId: string | null,
  canApply: () => boolean = () => true,
) {
  if (!nextProjectId) {
    if (canApply()) {
      projectContext.value = null
      projectInstructions.value = null
      projectMemory.value = null
      projectMemoryStatus.value = 'idle'
      canEditSharedProject.value = false
    }

    return
  }

  if (
    projectContext.value?.id === nextProjectId
    && projectContext.value.name !== 'Project'
    && projectInstructions.value !== undefined
  ) {
    return
  }

  if (canApply()) {
    projectContext.value = {
      id: nextProjectId,
      name: 'Project',
    }
  }

  try {
    const project = await fetchProjectContext(nextProjectId)

    if (!canApply()) {
      return
    }

    projectContext.value = {
      id: project.id,
      name: project.name,
    }
    canEditSharedProject.value = Boolean((project as Project).audience)
      && hasProjectRole((project as Project).role ?? 'owner', 'edit')
    projectInstructions.value = (project as ProjectDetails).instructions ?? null
    projectMemory.value = (project as ProjectDetails).memory ?? null
    projectMemoryStatus.value = (
      project as ProjectDetails
    ).memoryStatus ?? 'idle'
  } catch (exception) {
    if (!canApply()) {
      return
    }

    const parsedException = parseError(exception)

    if (parsedException.status === 404) {
      projectId.value = null
      projectContext.value = null
      projectInstructions.value = null
      projectMemory.value = null
      projectMemoryStatus.value = 'idle'
      canEditSharedProject.value = false
    }
  }
}

if (import.meta.server && projectId.value) {
  await syncProjectContext(projectId.value)
}

if (import.meta.client) {
  watch(() => {
    return chat.value?.projectId ?? null
  }, (nextProjectId) => {
    if (projectId.value === nextProjectId) {
      return
    }

    projectId.value = nextProjectId
  }, { immediate: true })

  watch(projectId, async (nextProjectId, _previousProjectId, onCleanup) => {
    let isStale = false

    onCleanup(() => {
      isStale = true
    })

    await syncProjectContext(nextProjectId, () => {
      return !isStale && projectId.value === nextProjectId
    })
  }, { immediate: true })
}

/**
 * The composer of the new-chat page clears the shared skill and command when
 * it unmounts, and its unmount hook runs after the mount hook of this page,
 * so both are set one tick later.
 */
async function takeAttachmentsFromNewChat() {
  const handedOff = attachmentsHandOff.take(chatSlug)

  if (!handedOff) {
    return
  }

  files.value = [...files.value, ...handedOff.files]
  attachedArtifacts.value = [
    ...attachedArtifacts.value,
    ...handedOff.artifacts,
  ]

  await nextTick()

  if (handedOff.skill) {
    skillInvocation.set(handedOff.skill, handedOff.skill.source)
  }

  if (handedOff.builtinCommand) {
    builtinCommand.set(handedOff.builtinCommand)
  }
}

onMounted(() => {
  takeAttachmentsFromNewChat()

  hideMessages.value = false

  nuxtApp.callHook('chat:rendered', scrollContainerRef)
})

const {
  spacerHeight,
  hiddenTopHeight,
  waitingForDimensions,
  reservePinnedSpace,
} = useChatScrollSpacer({
  scrollContainerRef,
  messagesEndRef,
  messagesDomRefs,
  chatSdk,
})

if (import.meta.client) {
  watch(
    [
      pendingClarification,
      isClarifying,
      () => {
        return !!currentResearchJob.value
          && currentResearchJob.value.status !== 'completed'
      },
      customResearch.isOpen,
      customResearch.answers,
    ],
    async ([clarification, clarifying, jobActive, setupOpen]) => {
      if (!clarification && !clarifying && !jobActive && !setupOpen) {
        return
      }

      await nextTick()
      reservePinnedSpace()
    },
  )

  // Reserve the pinned space as soon as the pending image skeleton is about
  // to render, instead of waiting for captureMessageDimensions()'s own
  // 150ms-debounced pin. This closes the empty gap between the loader hiding
  // and the skeleton settling into place.
  //
  // Deliberately rising-edge only — do NOT also re-run this on the
  // phantom-to-real swap (falling edge). Measured empirically (see the
  // scroll-spacer image e2e scenario): re-running reservePinnedSpace() at
  // that swap calls messagesEndRef.scrollIntoView() while the real skeleton
  // is still settling into the v-for, which can clamp scrollTop to 0 and
  // visibly un-pin the conversation until adjustSpacerAfterResponse() fixes
  // it again at 'ready' — actively worse than the brief staleness it was
  // meant to correct for a model that streams reasoning before the tool
  // call. adjustSpacerAfterResponse() still corrects that rarer case once
  // the turn finishes.
  watch(isImageGenerationSkeletonVisible, async (isPending) => {
    if (!isPending) {
      return
    }

    await nextTick()
    reservePinnedSpace('instant')
  })
}

function openProjectPicker() {
  projectPickerRef.value?.open(projectId.value)
}

async function onProjectPickerSubmit(payload: {
  projectId: string | null
  projectName: string | null
}) {
  if (payload.projectId === projectId.value) {
    return
  }

  try {
    await $fetch(`/api/v1/chats/${route.params.slug}/project`, {
      method: 'PATCH',
      body: { projectId: payload.projectId },
    })

    projectId.value = payload.projectId
    projectContext.value = payload.projectId
      ? {
        id: payload.projectId,
        name: payload.projectName || 'Project',
      }
      : null
    projectInstructions.value = payload.projectId
      ? undefined
      : null
    projectMemory.value = null
    projectMemoryStatus.value = payload.projectId ? 'stale' : 'idle'

    useSuccessMessage(
      payload.projectId
        ? 'Moved to project. Future messages will use this project context.'
        : 'Removed from project. Future messages will not use project context.',
    )
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to move chat',
      parsedException.why,
    )
  }
}

async function clearProjectContext() {
  await onProjectPickerSubmit({
    projectId: null,
    projectName: null,
  })
}

const { hapticRigid, hapticSoft } = useHaptics()

const selectedMessageId = shallowRef<string | null>(null)
const selectedAnchorEl = shallowRef<HTMLElement | null>(null)
const selectedPointer = shallowRef<{ x: number, y: number } | null>(null)

interface MessageRenderModel {
  parts: UIMessage['parts']
  keys: string[]
  textContinuations: boolean[]
  carousels: Map<UIMessage['parts'][number], FileUIPart[]>
  gallery: UIMessage['parts']
}

const messageRenderModels = new WeakMap<object, MessageRenderModel>()

/**
 * The parts a message renders, their keys and which texts go on, built once
 * per parts array: the template reads them for every part of every message on
 * each streamed update, and earlier messages keep their parts array.
 */
function getMessageRenderModel(message: UIMessage): MessageRenderModel {
  const cached = messageRenderModels.get(message.parts)

  if (cached) {
    return cached
  }

  const displayParts = getDisplayMessageParts({
    role: message.role,
    parts: joinSplitAnswerText(message.parts),
  })
  const grouped = groupGeneratedImageParts(
    message,
    orderOutputCardPartsLast(displayParts),
    getRenderedPartKeys(displayParts),
  )
  const model: MessageRenderModel = {
    parts: grouped.parts,
    keys: grouped.keys,
    textContinuations: getTextContinuations(
      message,
      grouped.parts,
    ),
    carousels: grouped.carousels,
    gallery: grouped.gallery,
  }

  messageRenderModels.set(message.parts, model)

  return model
}

function getAssistantDisplayText(
  message: UIMessage,
  part: TextUIPart,
): string {
  const text = stripModelCitationMarkers(part.text)

  if (!hasSandboxReference(text)) {
    return text
  }

  const partIndex = getRenderedMessageParts(message).indexOf(part)
  const precedingTexts = getRenderedMessageParts(message)
    .slice(0, Math.max(partIndex, 0))
    .flatMap((candidate) => {
      return candidate.type === 'text'
        ? [stripModelCitationMarkers(candidate.text)]
        : []
    })

  return resolveSandboxFileLinks(
    text,
    getOfficeOutputFiles(message),
    precedingTexts,
  )
}

function getRenderedMessageParts(message: UIMessage): UIMessage['parts'] {
  return getMessageRenderModel(message).parts
}

function getRenderedPartKey(message: UIMessage, index: number): string {
  return getMessageRenderModel(message).keys[index] ?? `part-${index}`
}

function getImageCarousel(
  message: UIMessage,
  part: UIMessage['parts'][number],
): FileUIPart[] | null {
  return getMessageRenderModel(message).carousels.get(part) ?? null
}

function isTextUIPart(
  message: Pick<UIMessage, 'role'>,
  part: UIMessage['parts'][number],
): part is TextUIPart {
  return part.type === 'text'
    && part.text.trim().length > 0
    && !isChatErrorTextPart(part)
    && !isPersistedFailureTextPart(message, part)
}

const selectedMessageCopyText = computed<string | null>(() => {
  const selectedMessage = chatSdk.messages.find((message) => {
    return message.id === selectedMessageId.value
  })

  if (!selectedMessage) {
    return null
  }

  const parts = joinSplitAnswerText(selectedMessage.parts)
  const textParts = parts.filter((part) => {
    return isTextUIPart(selectedMessage, part)
  })

  if (textParts.length === 0) {
    return null
  }

  return textParts.map((part) => {
    return selectedMessage.role === 'assistant'
      ? resolveSandboxFileLinks(
        stripModelCitationMarkers(part.text),
        [],
      )
      : part.text
  }).join('\n\n')
})

function onMessageSelect(
  messageId: string,
  pointer?: { x: number, y: number },
) {
  if (selectedMessageId.value === messageId) return

  hapticRigid()

  selectedMessageId.value = messageId
  selectedPointer.value = pointer ?? null

  nuxtApp.callHook('chat:message-selected', messageId)

  const messageIndex = chatSdk.messages.findIndex(m => m.id === messageId)

  selectedAnchorEl.value = messagesDomRefs.value?.[messageIndex] ?? null
}

function resetMessageSelection() {
  selectedMessageId.value = null
  selectedAnchorEl.value = null
  selectedPointer.value = null

  nuxtApp.callHook('chat:message-selected', null)
}

function clearMessageSelection() {
  hapticSoft()

  resetMessageSelection()
}

watch(() => route.params.slug, () => {
  if (!selectedMessageId.value) {
    return
  }

  resetMessageSelection()
})

const connectorConsentItems = computed<
  Map<string, ConnectorConsentItem[]>
>(() => {
  return getFirstConnectorConsentItems(chatSdk.messages)
})

const voiceCall = useVoiceCall()

const readAloud = useReadAloud()

onMounted(readAloud.warmUpDeviceVoices)
watch(() => route.params.slug, readAloud.stop)
onBeforeUnmount(() => {
  readAloud.stop()
  readAloud.dismissNotice()
})

const selectedMessageInfo = computed(() => {
  return resolveMessageMenuInfo(
    readAloud.withReadAloudCosts(chatSdk.messages),
    selectedMessageId.value,
    voiceCall.getChatCost(
      String(route.params.slug),
      chat.value?.voiceChatCost ?? 0,
    ),
  )
})

if (import.meta.client) {
  onMounted(() => {
    if (!import.meta.dev && !isE2eTestHooksEnabled) {
      return
    }

    const testWindow = window as typeof window & {
      __besidkaChatTest?: {
        selectMessage: (messageId: string) => void
      }
    }

    testWindow.__besidkaChatTest = {
      selectMessage: onMessageSelect,
    }
  })

  onUnmounted(() => {
    if (!import.meta.dev && !isE2eTestHooksEnabled) {
      return
    }

    const testWindow = window as typeof window & {
      __besidkaChatTest?: {
        selectMessage: (messageId: string) => void
      }
    }

    delete testWindow.__besidkaChatTest
  })
}

const { isFeatureGroupOff } = useSpacePolicy()
const isSharedMemoryOpen = shallowRef<boolean>(false)
const sharedMemoryDraft = shallowRef<SharedMemoryInput | null>(null)

/** What a chat read from Google stays with the person, see the server check. */
const canAddToProjectMemory = computed<boolean>(() => {
  return canEditSharedProject.value
    && !!selectedMessageCopyText.value
    && !isChatHoldingGoogleData(chatSlug)
    && !isFeatureGroupOff('memory')
})

function addToProjectMemory() {
  if (!selectedMessageCopyText.value) {
    return
  }

  sharedMemoryDraft.value = toSharedMemoryDraft(selectedMessageCopyText.value)
  isSharedMemoryOpen.value = true
}

const canDeleteSelectedMessage = computed<boolean>(() => {
  return !['submitted', 'streaming'].includes(chatSdk.status)
    && chatSdk.messages.length > 1
})

/** A reply is saved only when it is complete, and then it can be read. */
const canReadSelectedMessage = computed<boolean>(() => {
  const message = chatSdk.messages.find(({ id }) => {
    return id === selectedMessageId.value
  })
  const isRunning = ['submitted', 'streaming'].includes(chatSdk.status)
    && message?.id === chatSdk.messages.at(-1)?.id

  return readAloud.isAvailable.value
    && message?.role === 'assistant'
    && !isRunning
})

function readMessageAloud(messageId: string) {
  const message = chatSdk.messages.find(({ id }) => id === messageId)

  if (!message) {
    return
  }

  const metadata = message.metadata as ChatMessageMetadata | undefined

  readAloud.start({
    chatSlug: String(route.params.slug),
    messageId,
    parts: message.parts,
    saved: metadata?.readAloud,
  })
}

async function deleteMessage(messageId: string) {
  const result = await useConfirm({
    text: 'Delete this message?',
    subtitle: 'This message will be permanently removed. This cannot be '
      + 'undone.',
    actions: ['Delete'],
    labelDecline: 'Cancel',
    alert: true,
  })

  if (!result) {
    return
  }

  try {
    await $fetch(
      `/api/v1/chats/${route.params.slug}/messages/${messageId}`,
      { method: 'delete' },
    )

    chatSdk.messages = chatSdk.messages.filter((message) => {
      return message.id !== messageId
    })
    nuxtApp.callHook('chat:context-changed')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to delete message.',
      parsedException.why,
    )
  }
}

const branchPending = shallowRef(false)
const { handleConsentError } = useLegalConsent()

async function branchFromMessage(messageId: string) {
  branchPending.value = true

  try {
    const response = await $fetch('/api/v1/chats/branch', {
      method: 'post',
      body: {
        chatSlug: route.params.slug,
        messageId,
      },
    })

    navigateTo(`/chats/${response.slug}`)
  } catch (exception: any) {
    if (await handleConsentError(exception)) {
      return
    }

    useErrorMessage(
      exception.data?.statusMessage
      || exception.statusMessage
      || 'An error occurred while branching.',
    )
  } finally {
    branchPending.value = false
  }
}
</script>

<style scoped>
.chat-message--fit-content :deep(.js-chat-bubble) {
  width: fit-content;
  max-width: 100%;
}
</style>
