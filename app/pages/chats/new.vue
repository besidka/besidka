<template>
  <ChatContainer>
    <div
      v-if="hasSpaces"
      class="flex min-w-0 justify-center"
    >
      <SpaceBadge />
    </div>
    <SpaceKeysNotice />
    <ChatProjectInstructions
      v-if="projectInstructionsText || projectMemoryText"
      :project-id="projectContext?.id || null"
      :project-name="projectContext?.name || 'Project'"
      :instructions="projectInstructionsText"
      :memory="projectMemoryText"
    />
    <ChatMessage
      v-if="!isResearchVisible"
      role="assistant"
      :hide-assistant-avatar-on-mobile="false"
    >
      <p class="[--block-trim-bottom:0.375rem] [--block-trim-top:0.375rem]">
        How can I assist you today?
      </p>
    </ChatMessage>
    <LazyBackgroundLogo />
    <ChatMessage
      v-if="isHostedResearchVisible"
      role="user"
      data-testid="research-clarify-topic"
    >
      <p class="chat-markdown">
        {{ pendingResearchQuery }}
      </p>
    </ChatMessage>
    <ChatDeepResearchClarify
      v-if="pendingClarification || isClarifying"
      :clarification="pendingClarification"
      :loading="isClarifying"
      @submit="submitResearchClarification"
      @skip="() => submitResearchClarification([])"
    />
    <ChatDeepResearchSetup
      v-if="customResearch.isOpen.value"
      :topic="customResearch.topic.value"
      :clarification="customResearch.clarification.value"
      :answers="customResearch.answers.value"
      :is-clarifying="customResearch.isClarifying.value"
      :last-options="customResearch.lastOptions.value"
      :reasoning="reasoning"
      @answer="customResearch.submitAnswers"
      @start="startCustomResearch"
      @cancel="cancelCustomResearch"
    />
    <ChatDeepResearchPending
      v-if="startingResearchJob"
      :job="startingResearchJob"
      :elapsed-ms="0"
    />
    <div ref="messagesEndRef" />
  </ChatContainer>
  <div
    v-if="isResearchVisible"
    data-testid="clarify-input-spacer"
    :style="{
      height: `${clarifyInputHeight + INITIAL_SPACER_PADDING}px`,
    }"
  />
  <ChatInput
    v-model:message="message"
    v-model:files="files"
    v-model:attached-artifacts="attachedArtifacts"
    v-model:tools="tools"
    v-model:reasoning="reasoning"
    v-model:memory-excluded="memoryExcluded"
    display-project-picker
    :project-context="projectContext"
    :messages-length="0"
    :is-clarifying="isClarifying"
    :is-sending="pending"
    :is-research-setup-open="customResearch.isOpen.value"
    :stop="() => {}"
    :regenerate="() => {}"
    @clear-project-context="clearProject"
    @open-project-picker="openProjectPicker"
    @submit="onSubmit"
  />

  <LazyChatInputProjectPicker
    ref="projectPickerRef"
    @submit="onProjectPickerSubmit"
  />
</template>
<script setup lang="ts">
import { parseError } from 'evlog'
import type { TextUIPart, FileUIPart } from 'ai'
import type { Tools } from '#shared/types/chats.d'
import type { FileMetadata } from '#shared/types/files.d'
import type { MessageVoiceInput } from '#shared/types/voice-input.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { AttachedArtifact } from '~/types/chat-input-tools'
import type { ComposerAttachments } from '~/composables/composer-draft'
import { toArtifactAttachmentPart } from '#shared/utils/artifacts'
import { withDriveFileParts } from '#shared/utils/google-drive'
import type { CustomResearchStart } from '~/composables/custom-research-setup'
import type { CustomResearchStartOptions } from '#shared/types/research-custom.d'
import type {
  ResearchAnswer,
  ResearchClarificationResponse,
  ResearchJobView,
} from '#shared/types/research.d'
import { isWebSearchTool } from '#shared/utils/message-metadata'

definePageMeta({
  layout: 'chat',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'New Chat',
})

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const { handleConsentError } = useLegalConsent()
const prefStorage = usePreferenceStorage()
const nuxtApp = useNuxtApp()
const { userModel } = useUserModel()
const { hasSpaces, followSpace } = useSpace()
const { resolveWebSearchMode } = useAutoWebSearch()
const message = customRef<string>((track, trigger) => ({
  get() {
    track()

    return prefStorage.getItem('chat_input') ?? ''
  },
  set(value) {
    prefStorage.setItem('chat_input', value)
    trigger()
  },
}))
const files = ref<FileMetadata[]>([])
const attachedArtifacts = ref<AttachedArtifact[]>([])
const skillInvocation = useComposerSkillInvocation()
const attachmentsHandOff = useComposerAttachmentsHandOff()
let createdChatSlug: string | null = null
const composerVoiceInput = useComposerVoiceInput()
const builtinCommand = useComposerBuiltinCommand()
const savedWebSearchTool = prefStorage.getItem('settings_web_search_tool')
const tools = shallowRef<Tools>(
  isWebSearchTool(savedWebSearchTool) ? [savedWebSearchTool] : [],
)
const connectorSelection = useChatConnectorSelection()
const besidkaToolsSelection = useBesidkaToolsSelection()
const googleToolsSelection = useGoogleToolsSelection()
const pending = shallowRef<boolean>(false)
const isClarifying = shallowRef<boolean>(false)
const isCreatingResearchChat = shallowRef<boolean>(false)
const pendingClarification = shallowRef<
  ResearchClarificationResponse | null
>(null)
const pendingResearchQuery = shallowRef<string>('')
const clarifyInputHeight = shallowRef<number>(0)
const messagesEndRef = ref<HTMLDivElement | null>(null)

// Issue #1 (round-3): while the research PUT is in flight, render the same
// synthetic pending job used by useChatResearch() on the existing-chat path
// (see buildLocalPendingResearchJob in app/composables/chat-research.ts) so
// there is instant visual feedback instead of 10-15s of dead air before
// navigation. Only meaningful while isCreatingResearchChat is true — the
// user's chosen model is guaranteed to be a research model at that point
// (guarded by isDeepResearchModel() below), but buildLocalPendingResearchJob
// still returns null defensively if that ever stops holding.
const startingResearchAnswers = shallowRef<ResearchAnswer[]>([])
const deepResearch = useComposerDeepResearch()
const customResearch = useCustomResearchSetup()
const startingCustomResearch = shallowRef<CustomResearchStart | null>(null)

const startingResearchJob = computed<ResearchJobView | null>(() => {
  if (!isCreatingResearchChat.value) {
    return null
  }

  if (startingCustomResearch.value) {
    const { messageId, model, options } = startingCustomResearch.value

    return buildLocalPendingCustomResearchJob(
      messageId,
      model,
      options,
      startingResearchAnswers.value,
    )
  }

  return buildLocalPendingResearchJob(
    '',
    userModel.value,
    startingResearchAnswers.value,
  )
})

const isHostedResearchVisible = computed<boolean>(() => {
  return !!pendingClarification.value
    || isClarifying.value
    || !!startingResearchJob.value
})

const isResearchVisible = computed<boolean>(() => {
  return isHostedResearchVisible.value || customResearch.isOpen.value
})

// new.vue has no chat-scroll-spacer (that composable measures message DOM
// dimensions, and there are no messages here yet) — the fixed ChatInput's own
// reported height is the most direct way to reserve enough room for the
// clarify form's controls to clear it. INITIAL_SPACER_PADDING mirrors the
// margin useChatScrollSpacer()'s reservePinnedSpace() adds on the
// existing-chat page, and — unlike the mobile-only spacer this replaced — the
// reservation now applies at every breakpoint, since a long clarify form can
// grow taller than the viewport on desktop too.
nuxtApp.hook('chat-input:height', (height: number) => {
  clarifyInputHeight.value = height
})

if (import.meta.client) {
  watch(
    [
      pendingClarification,
      isClarifying,
      startingResearchJob,
      customResearch.isOpen,
      customResearch.answers,
    ],
    async () => {
      if (!isResearchVisible.value) {
        return
      }

      await nextTick()
      messagesEndRef.value?.scrollIntoView({ behavior: 'smooth' })
    },
  )
}

const { defaultReasoningLevel } = useUserSetting()
const reasoning = shallowRef<ReasoningLevel>(
  resolveInitialReasoningLevel(
    defaultReasoningLevel.value,
    prefStorage.getItem('settings_reasoning_level'),
  ),
)
const memoryExcluded = shallowRef<boolean>(false)

function parseRouteProjectId(projectId: unknown): string | null {
  return typeof projectId === 'string' && projectId.length > 0
    ? projectId
    : null
}

const routeProjectId = computed<string | null>(() => {
  return parseRouteProjectId(route.query.projectId)
})

interface ProjectDetails {
  id: string
  name: string
  instructions: string | null
  memory: string | null
  memoryStatus:
    | 'idle'
    | 'stale'
    | 'refreshing'
    | 'ready'
    | 'failed'
    | 'unavailable'
    | 'disabled'
}

const projectId = shallowRef<string | null>(routeProjectId.value)
const projectContext = useState<{ id: string, name: string } | null>(
  'chats-new:project-context',
  () => null,
)
const projectInstructions = useState<string | null | undefined>(
  'chats-new:project-instructions',
  () => undefined,
)
const projectMemory = useState<string | null>(
  'chats-new:project-memory',
  () => null,
)
const projectMemoryStatus = useState<ProjectDetails['memoryStatus']>(
  'chats-new:project-memory-status',
  () => 'idle',
)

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

if (!projectId.value) {
  projectContext.value = null
  projectInstructions.value = null
  projectMemory.value = null
  projectMemoryStatus.value = 'idle'
} else if (projectContext.value?.id !== projectId.value) {
  projectContext.value = {
    id: projectId.value,
    name: 'Project',
  }
  projectInstructions.value = undefined
  projectMemory.value = null
  projectMemoryStatus.value = 'stale'
}

interface ProjectPickerInstance {
  open: (projectId: string | null) => void
  close: () => void
}

const projectPickerRef = shallowRef<ProjectPickerInstance | null>(null)

function updateProjectQuery(
  nextProjectId: string | null,
) {
  if (import.meta.server) {
    return
  }

  router.replace({
    query: {
      ...route.query,
      projectId: nextProjectId || undefined,
    },
  })
}

function clearProject() {
  projectId.value = null
  projectContext.value = null
  projectInstructions.value = null
  projectMemory.value = null
  projectMemoryStatus.value = 'idle'

  updateProjectQuery(null)
}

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
      name: projectContext.value?.id === nextProjectId
        ? projectContext.value.name
        : 'Project',
    }
    projectInstructions.value = undefined
    projectMemory.value = null
    projectMemoryStatus.value = 'stale'
  }

  try {
    const project = await fetchProjectContext(nextProjectId)

    if (!canApply()) {
      return
    }

    await followSpace(project.organizationId)

    projectContext.value = {
      id: project.id,
      name: project.name,
    }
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
      clearProject()
    }
  }
}

if (import.meta.server && projectId.value) {
  await syncProjectContext(projectId.value)
}

if (import.meta.client) {
  watch(routeProjectId, (nextProjectId) => {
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

onMounted(() => {
  // Restore a draft backed up by a previously failed send (e.g. after a
  // /signin redirect or a PWA relaunch), unless the input already has text.
  if (message.value?.trim()) {
    return
  }

  const backup = useChatDraftBackup().peek()

  if (backup) {
    message.value = backup
  }
})

function openProjectPicker() {
  projectPickerRef.value?.open(projectId.value)
}

function onProjectPickerSubmit(payload: {
  projectId: string | null
  projectName: string | null
}) {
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

  updateProjectQuery(payload.projectId)
}

onBeforeUnmount(() => {
  if (customResearch.isOpen.value) {
    useChatDraftBackup()
      .save(joinDraftTexts(customResearch.cancel(), message.value))
  }

  if (!createdChatSlug) {
    return
  }

  attachmentsHandOff.handOff(createdChatSlug, {
    files: [...files.value],
    artifacts: [...attachedArtifacts.value],
    skill: skillInvocation.invocation.value,
    builtinCommand: builtinCommand.command.value,
  })
})

/**
 * ChatInput clears the composer on submit, and the user may have written the
 * next message since then. A failed send puts its message back in front of
 * that one.
 */
function restoreFailedMessage(text: string, attachments: ComposerAttachments) {
  const merged = mergeAttachments(attachments, {
    files: files.value,
    artifacts: attachedArtifacts.value,
  })

  message.value = joinDraftTexts(text, message.value)
  files.value = merged.files
  attachedArtifacts.value = merged.artifacts
  useChatDraftBackup().save(message.value)
}

interface DeferredResearchDraft {
  draft: string
  draftFiles: FileMetadata[]
}

let deferredResearchDraft: DeferredResearchDraft | null = null

async function createResearchChat(
  draft: string,
  draftFiles: FileMetadata[],
  answers: ResearchAnswer[],
  custom: CustomResearchStart | null = null,
): Promise<boolean> {
  const draftBackup = useChatDraftBackup()
  const draftVoiceInput = composerVoiceInput.take()

  pending.value = true
  startingResearchAnswers.value = answers
  startingCustomResearch.value = custom
  isCreatingResearchChat.value = true

  try {
    const response = await $fetch('/api/v1/chats/new', {
      method: 'put',
      body: {
        parts: [
          {
            type: 'text',
            text: draft,
          } as TextUIPart,
          ...(draftFiles.length
            ? withDriveFileParts(
              draftFiles,
              draftFiles.map((file): FileUIPart => ({
                type: 'file',
                mediaType: file.type,
                filename: file.name,
                url: getFileUrl(file.storageKey),
              })),
            )
            : []
          ),
        ] as (TextUIPart | FileUIPart)[],
        tools: custom ? [] : tools.value,
        webSearchMode: resolveWebSearchMode(custom ? [] : tools.value),
        reasoning: reasoning.value,
        model: custom?.model ?? userModel.value,
        research: {
          answers,
          ...(custom ? { custom: custom.options } : {}),
        },
        ...(projectId.value ? { projectId: projectId.value } : {}),
        ...(memoryExcluded.value ? { memoryExcluded: true } : {}),
        ...(draftVoiceInput ? { voiceInput: draftVoiceInput } : {}),
      },
      cache: 'no-cache',
    })

    if (!response?.slug) {
      throw createError({
        statusCode: 500,
        statusMessage: 'Failed to create a new chat.',
      })
    }

    draftBackup.clear()

    if ('researchError' in response && response.researchError) {
      useErrorMessage(
        response.researchError.message
        || 'An error occurred while starting research.',
        response.researchError.why,
      )
    }

    createdChatSlug = response.slug
    await navigateTo(`/chats/${response.slug}`)

    return true
  } catch (exception) {
    if (custom) {
      draftBackup.save(draft)
    } else {
      restoreFailedMessage(draft, { files: draftFiles, artifacts: [] })
    }

    pendingResearchQuery.value = ''
    composerVoiceInput.restore(draftVoiceInput)

    const parsedException = parseError(exception)

    if (parsedException.status === 401) {
      await auth.fetchSession({ disableCookieCache: true })

      if (!auth.session.value) {
        await navigateTo('/signin')

        return false
      }
    }

    useErrorMessage(
      parsedException.message
      || 'An error occurred while starting research.',
      parsedException.why,
    )

    return false
  } finally {
    pending.value = false
    isCreatingResearchChat.value = false
  }
}

async function startCustomResearch(
  options: CustomResearchStartOptions,
): Promise<void> {
  await customResearch.start(options, async (research) => {
    pendingResearchQuery.value = research.topic

    return await createResearchChat(
      research.topic,
      [],
      research.answers,
      research,
    )
  })
}

function cancelCustomResearch() {
  message.value = joinDraftTexts(customResearch.cancel(), message.value)
}

function submitResearchClarification(answers: ResearchAnswer[]): void {
  const deferred = deferredResearchDraft

  deferredResearchDraft = null
  // pendingResearchQuery is intentionally kept — the topic bubble and the
  // synthetic pending block below both stay visible for the duration of
  // createResearchChat()'s PUT, instead of the old behavior where clearing
  // it immediately here brought back the "How can I assist you today?"
  // greeting for the 10-15s the request takes to resolve.
  pendingClarification.value = null

  if (!deferred) {
    pendingResearchQuery.value = ''

    useErrorMessage(
      'Failed to start research',
      'Your message could not be recovered. Please try again.',
    )

    return
  }

  createResearchChat(deferred.draft, deferred.draftFiles, answers)
}

// Mirrors useChat()'s requestResearchClarification: on a clarify-fetch
// failure, fall back to starting the research anyway with no answers rather
// than stranding the user on a page that already optimistically cleared
// their draft.
async function requestResearchClarification(
  draft: string,
  draftFiles: FileMetadata[],
): Promise<void> {
  isClarifying.value = true
  pendingResearchQuery.value = draft
  deferredResearchDraft = { draft, draftFiles }

  try {
    const response = await $fetch<ResearchClarificationResponse>(
      '/api/v1/chats/research/clarify',
      {
        method: 'POST',
        body: {
          model: userModel.value,
          topic: draft,
        },
      },
    )

    pendingClarification.value = response
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to prepare research questions',
      parsedException.why,
    )

    submitResearchClarification([])
  } finally {
    isClarifying.value = false
  }
}

async function createChat(
  parts: (TextUIPart | FileUIPart)[],
  voiceInput?: MessageVoiceInput[],
  onCreated?: (slug: string) => void,
): Promise<void> {
  const response = await $fetch('/api/v1/chats/new', {
    method: 'put',
    body: {
      parts,
      tools: tools.value,
      webSearchMode: resolveWebSearchMode(tools.value),
      reasoning: reasoning.value,
      ...(projectId.value ? { projectId: projectId.value } : {}),
      ...(memoryExcluded.value ? { memoryExcluded: true } : {}),
      ...(voiceInput ? { voiceInput } : {}),
    },
    cache: 'no-cache',
  })

  if (!response?.slug) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to create a new chat.',
    })
  }

  useChatDraftBackup().clear()
  connectorSelection.handOff(response.slug)
  besidkaToolsSelection.handOff(response.slug)
  googleToolsSelection.handOff(response.slug)
  createdChatSlug = response.slug
  onCreated?.(response.slug)
  await navigateTo(`/chats/${response.slug}`)
}

async function showSendError(exception: unknown): Promise<void> {
  if (await handleConsentError(exception)) {
    return
  }

  const parsedException = parseError(exception)

  if (parsedException.status === 401) {
    // Bypass the 5-minute cookie cache: a 401 means the server session is
    // gone, and a cached get-session would mask that and skip the redirect.
    await auth.fetchSession({ disableCookieCache: true })

    if (!auth.session.value) {
      await navigateTo('/signin')

      return
    }
  }

  useErrorMessage(
    parsedException.message
    || 'An error occurred while sending the message.',
    parsedException.why,
  )
}

/** The first question of a voice call. The typed draft stays as it is. */
async function askByVoice(
  question: string,
  _callId: string,
  onChatCreated?: (slug: string) => void,
): Promise<void> {
  const { model } = getModel(userModel.value)

  if (pending.value || isClarifying.value || isDeepResearchModel(model)) {
    throw new Error('This chat cannot take a question by voice now')
  }

  pending.value = true

  try {
    await createChat(
      [{ type: 'text', text: question }],
      undefined,
      onChatCreated,
    )
  } catch (exception) {
    await showSendError(exception)

    throw exception
  } finally {
    pending.value = false
  }
}

if (import.meta.client) {
  onScopeDispose(useVoiceCall().bindChat({
    slug: null,
    reply: null,
    readProgress: null,
    lastUserMessageId: () => null,
    ask: askByVoice,
    stop: () => {},
    showTurns: async () => {},
  }))
}

async function onSubmit() {
  if (pending.value || isClarifying.value) {
    return
  }

  // ChatInput clears the textarea and attached files optimistically on submit,
  // so snapshot both first — a failed send (e.g. a 401 from a dead session)
  // must never lose what the user typed or attached.
  const draft = message.value
  const draftFiles = [...files.value]
  const draftArtifacts = [...attachedArtifacts.value]
  const draftSkillInvocation = skillInvocation.invocation.value
    ? { ...skillInvocation.invocation.value }
    : null
  const draftSkillPart = skillInvocation.part.value
  const draftBuiltinPart = builtinCommand.part.value
  const draftVoiceInput = composerVoiceInput.take()
  const { model } = getModel(userModel.value)

  if (deepResearch.isOn.value && !draftBuiltinPart && draft.trim()) {
    composerVoiceInput.restore(draftVoiceInput)
    await customResearch.begin(draft)

    return
  }

  if (
    isDeepResearchModel(model)
    && !pendingClarification.value
    && !draftBuiltinPart
    && draft.trim()
  ) {
    composerVoiceInput.restore(draftVoiceInput)
    await requestResearchClarification(draft, draftFiles)

    return
  }

  pending.value = true

  try {
    await createChat(
      [
        ...(draft.trim() || (!draftSkillPart && !draftBuiltinPart)
          ? [{
            type: 'text',
            text: draft,
          } as TextUIPart]
          : []
        ),
        ...(draftFiles.length
          ? withDriveFileParts(
            draftFiles,
            draftFiles.map((file): FileUIPart => ({
              type: 'file',
              mediaType: file.type,
              filename: file.name,
              url: getFileUrl(file.storageKey),
            })),
          )
          : []
        ),
        ...draftArtifacts.map(toArtifactAttachmentPart),
        ...(draftSkillPart ? [draftSkillPart] : []),
        ...(draftBuiltinPart ? [draftBuiltinPart] : []),
      ] as (TextUIPart | FileUIPart)[],
      draftVoiceInput,
    )
  } catch (exception) {
    // Back up the draft only on a real failure (a successful send never leaves
    // one behind) and restore the optimistically-cleared input and files.
    restoreFailedMessage(
      draftBuiltinPart
        ? `/${draftBuiltinPart.data.command} ${draft}`
        : draft,
      { files: draftFiles, artifacts: draftArtifacts },
    )

    if (draftSkillInvocation) {
      skillInvocation.restore(draftSkillInvocation)
    }

    composerVoiceInput.restore(draftVoiceInput)
    await showSendError(exception)
  } finally {
    pending.value = false
  }
}
</script>
