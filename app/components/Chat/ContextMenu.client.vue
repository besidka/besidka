<template>
  <Teleport
    v-if="anchorEl && messageId"
    :to="anchorEl"
  >
    <ul
      ref="menu"
      class="absolute z-[9999] menu menu-xs flex-nowrap bg-base-100 rounded-xl shadow-lg border border-base-200 w-64 p-1 select-none overflow-x-hidden overflow-y-auto overscroll-contain transition-[opacity,visibility] duration-200"
      :class="{
        invisible: !menuStyle || isTextSelecting,
        'opacity-0': isTextSelecting,
      }"
      :style="menuStyle"
      @pointerdown.stop
      @contextmenu.stop.prevent
    >
      <template v-if="info">
        <li>
          <div
            data-testid="message-menu-info"
            class="menu-title w-full min-w-0 flex flex-col gap-1 !p-2 cursor-default"
          >
            <div
              v-if="dateTimeInfo.date"
              v-tooltip="`${dateTimeInfo.date} · ${dateTimeInfo.time}`"
              data-testid="message-menu-datetime"
              class="truncate text-right text-xs font-normal text-base-content/50"
            >
              {{ dateTimeInfo.date }} · {{ dateTimeInfo.time }}
            </div>
            <div
              v-if="info.model"
              data-testid="message-menu-model"
              class="flex min-w-0 items-center justify-between gap-3 text-xs"
            >
              <span class="shrink-0 font-normal text-base-content/50">Model</span>
              <span
                v-tooltip="info.model"
                class="min-w-0 truncate font-normal text-base-content"
              >
                {{ modelDisplayName }}
              </span>
            </div>
            <div
              v-if="info.providerLabel"
              data-testid="message-menu-provider"
              class="flex min-w-0 items-center justify-between gap-3 text-xs"
            >
              <span class="shrink-0 font-normal text-base-content/50">Provider</span>
              <span class="flex min-w-0 items-center justify-end gap-1.5 font-normal text-base-content">
                <Icon
                  v-if="info.providerKind === 'provider'"
                  name="lucide:key-round"
                  size="14"
                  class="shrink-0"
                />
                <ProviderIcon
                  v-else-if="info.providerId"
                  :provider-id="info.providerId"
                  :label="info.providerLabel"
                  class="size-3.5 shrink-0"
                />
                <span
                  v-tooltip="providerDisplayLabel"
                  class="min-w-0 truncate"
                >{{ providerDisplayLabel }}</span>
              </span>
            </div>
            <div
              v-if="isReasoningRowVisible"
              data-testid="message-menu-reasoning"
              class="flex min-w-0 items-center justify-between gap-3 text-xs"
            >
              <span class="shrink-0 font-normal text-base-content/50">Reasoning</span>
              <span class="flex min-w-0 flex-wrap items-center justify-end gap-1.5 font-normal text-base-content">
                <span
                  v-if="info.reasoningTokens !== undefined"
                  class="text-base-content/50"
                >
                  ({{ formatTokenCount(info.reasoningTokens) }} tokens)
                </span>
                <component :is="reasoningIconName" class="size-3.5 shrink-0" />
                <span class="capitalize">{{ reasoningLabel }}</span>
              </span>
            </div>
            <div
              v-if="toolsLabel"
              data-testid="message-menu-tools"
              class="flex min-w-0 items-center justify-between gap-3 text-xs"
            >
              <span class="shrink-0 font-normal text-base-content/50">Tools</span>
              <span
                v-tooltip="toolsLabel"
                class="flex min-w-0 items-center justify-end gap-1.5 font-normal text-base-content"
              >
                <Icon :name="toolsIconName" size="14" class="shrink-0" />
                <span class="min-w-0 truncate">{{ toolsLabel }}</span>
              </span>
            </div>
            <div
              v-if="info.tokens !== undefined"
              data-testid="message-menu-tokens"
              class="flex min-w-0 items-center justify-between gap-3 text-xs"
            >
              <span class="shrink-0 font-normal text-base-content/50">
                {{ tokensLabel }}
              </span>
              <span class="min-w-0 truncate font-normal text-base-content">
                {{ formatTokenCount(info.tokens) }}
              </span>
            </div>
            <div
              v-if="hasCostInfo"
              class="min-w-0 flex flex-col gap-1"
            >
              <span class="text-xs font-normal text-base-content/50">
                {{ hasEstimatedCost ? 'Cost (estimated)' : 'Cost' }}
              </span>
              <div
                v-if="info.cost !== undefined"
                data-testid="message-menu-cost-current"
                class="flex min-w-0 items-center justify-between gap-3 pl-2 text-xs"
              >
                <span class="shrink-0 font-normal text-base-content/50">
                  Current message
                </span>
                <span class="min-w-0 truncate font-normal text-base-content">
                  {{ formatMessageCost(info.cost, info.costIsEstimated) }}
                </span>
              </div>
              <div
                v-if="searchGroundingLabel"
                data-testid="message-menu-search-grounding"
                class="flex min-w-0 items-center justify-between gap-3 pl-2 text-xs"
              >
                <span class="shrink-0 font-normal text-base-content/50">
                  {{ searchRowLabel }}
                </span>
                <span
                  v-tooltip="searchGroundingLabel"
                  class="min-w-0 truncate font-normal text-base-content"
                >
                  {{ searchGroundingLabel }}
                </span>
              </div>
              <div
                v-if="info.voiceCost !== undefined"
                data-testid="message-menu-voice-input"
                class="flex min-w-0 items-center justify-between gap-3 pl-2 text-xs"
              >
                <span
                  class="flex shrink-0 items-center gap-1 font-normal text-base-content/50"
                >
                  <Icon
                    name="lucide:mic"
                    size="12"
                  />
                  Voice input
                </span>
                <span
                  v-tooltip="voiceInputTitle"
                  class="min-w-0 truncate font-normal text-base-content"
                >
                  {{ voiceInputValue }}
                </span>
              </div>
              <div
                v-if="info.readAloudCost !== undefined"
                data-testid="message-menu-read-aloud-cost"
                class="flex min-w-0 items-center justify-between gap-3 pl-2 text-xs"
              >
                <span
                  class="flex shrink-0 items-center gap-1 font-normal text-base-content/50"
                >
                  <Icon
                    name="lucide:volume-2"
                    size="12"
                  />
                  Read aloud
                </span>
                <span
                  v-tooltip="readAloudTitle"
                  class="min-w-0 truncate font-normal text-base-content"
                >
                  {{ readAloudValue }}
                </span>
              </div>
              <div
                v-if="info.costToMessage !== undefined"
                data-testid="message-menu-cost-to-message"
                class="flex min-w-0 items-center justify-between gap-3 pl-2 text-xs"
              >
                <span class="shrink-0 font-normal text-base-content/50">
                  Up to this message
                </span>
                <span class="min-w-0 truncate font-normal text-base-content">
                  {{
                    formatMessageCost(
                      info.costToMessage,
                      info.costToMessageIsEstimated,
                    )
                  }}
                </span>
              </div>
              <div
                v-if="info.chatTotalCost !== undefined"
                data-testid="message-menu-cost-chat-total"
                class="flex min-w-0 items-center justify-between gap-3 pl-2 text-xs"
              >
                <span class="shrink-0 font-normal text-base-content/50">
                  Chat total
                </span>
                <span class="min-w-0 truncate font-normal text-base-content">
                  {{
                    formatMessageCost(
                      info.chatTotalCost,
                      info.chatTotalCostIsEstimated,
                    )
                  }}
                </span>
              </div>
            </div>
          </div>
        </li>
      </template>
      <li
        v-if="info && showBranch"
        aria-hidden="true"
        class="pointer-events-none"
      >
        <hr class="border-base-200 !p-0 mt-1 mb-2">
      </li>
      <li v-if="showBranch">
        <button
          type="button"
          @click="onBranch"
        >
          <Icon name="lucide:git-branch-plus" size="14" />
          Branch chat from here
        </button>
      </li>
      <li
        v-if="hasCopyText && (info || showBranch)"
        aria-hidden="true"
        class="pointer-events-none"
      >
        <hr
          class="border-base-200 !p-0"
          :class="showBranch ? 'my-2' : 'mt-1 mb-2'"
        >
      </li>
      <template v-if="hasCopyText">
        <li>
          <button
            type="button"
            data-testid="message-menu-copy"
            @click="onCopy"
          >
            <Icon :name="copyIconName" size="14" />
            {{ copyLabel }}
          </button>
        </li>
        <li>
          <button
            type="button"
            data-testid="message-menu-copy-markdown"
            @click="onCopyMarkdown"
          >
            <Icon :name="copyMarkdownIconName" size="14" />
            {{ copyMarkdownLabel }}
          </button>
        </li>
        <li v-if="showReadAloud">
          <button
            type="button"
            data-testid="message-menu-read-aloud"
            @click="onReadAloud"
          >
            <Icon
              :name="isReadingAloud ? 'lucide:square' : 'lucide:volume-2'"
              size="14"
            />
            {{ isReadingAloud ? 'Stop reading' : 'Read aloud' }}
          </button>
        </li>
        <li v-if="showAddToProjectMemory">
          <button
            type="button"
            data-testid="message-menu-add-to-project-memory"
            @click="onAddToProjectMemory"
          >
            <Icon name="lucide:book-plus" size="14" />
            Add to project memory
          </button>
        </li>
      </template>
      <li
        v-if="showDelete"
        aria-hidden="true"
        class="pointer-events-none"
      >
        <hr class="border-base-200 !p-0 mt-1 mb-2">
      </li>
      <li v-if="showDelete">
        <button
          type="button"
          data-testid="message-menu-delete"
          class="flex w-full justify-start text-error"
          @click="onDelete"
        >
          <Icon name="lucide:trash-2" size="14" />
          Delete
        </button>
      </li>
    </ul>
  </Teleport>
</template>

<script setup lang="ts">
import type { MessageMenuInfo } from '#shared/utils/message-metadata'
import type { ModelTool } from '#shared/types/providers.d'
import { markdownToPlainText } from '#shared/utils/markdown-plain'
import {
  formatMessageCost,
  formatMessageDateTime,
  formatSearchGroundingUnits,
  formatTokenCount,
} from '#shared/utils/message-format'
import { providerMeta } from '#shared/utils/provider-meta'
import { findReadAloudModel } from '#shared/utils/read-aloud'
import { formatVoiceInputDuration } from '#shared/utils/voice-input'

const TOOL_LABELS: Record<ModelTool | 'deep_research', string> = {
  web_search: 'Web search',
  web_search_brave: 'Web search (Brave)',
  web_search_exa: 'Web search (Exa)',
  image_generation: 'Image generation',
  code_execution: CODE_EXECUTION_TOOL_LABEL,
  deep_research: 'Deep research',
}

const props = withDefaults(defineProps<{
  messageId: string | null
  anchorEl: HTMLElement | null
  info?: MessageMenuInfo | null
  pointer?: { x: number, y: number } | null
  showBranch?: boolean
  showDelete?: boolean
  copyText?: string | null
  showReadAloud?: boolean
  isReadingAloud?: boolean
  showAddToProjectMemory?: boolean
}>(), {
  info: null,
  pointer: null,
  showBranch: true,
  showDelete: true,
  copyText: null,
  showReadAloud: false,
  isReadingAloud: false,
  showAddToProjectMemory: false,
})

const emit = defineEmits<{
  branch: [messageId: string]
  delete: [messageId: string]
  readAloud: [messageId: string]
  addToProjectMemory: []
  close: []
}>()

const POINTER_MOVE_THRESHOLD_PX = 8
const SWALLOWED_CLICK_BACKSTOP_MS = 500

const { suppressImagePreview, releaseImagePreview } = useImagePreviewGuard()

const menu = useTemplateRef<HTMLUListElement>('menu')
let pointerDownTime = 0
let pointerDownX = 0
let pointerDownY = 0
let cancelSwallowedClick: (() => void) | null = null
let hasReleasedGuard = false
let isSwallowScheduled = false

const menuStyle = shallowRef<Record<string, string> | null>(
  null,
)
const isTextSelecting = shallowRef<boolean>(false)

const dateTimeInfo = computed(() => {
  return formatMessageDateTime(props.info?.createdAt)
})

const modelDisplayName = computed<string>(() => {
  if (!props.info?.model) {
    return ''
  }

  const { model } = getModel(props.info.model)

  return model ? getModelName(props.info.model) : props.info.model
})

const providerDisplayLabel = computed<string>(() => {
  return props.info?.providerKind === 'provider'
    ? `${props.info.providerLabel} (direct)`
    : props.info?.providerLabel ?? ''
})

const hasRequestedReasoning = computed<boolean>(() => {
  return !!props.info?.reasoning && props.info.reasoning !== 'off'
})

const isReasoningRowVisible = computed<boolean>(() => {
  return hasRequestedReasoning.value
    || (props.info?.reasoningTokens ?? 0) > 0
})

const reasoningLabel = computed<string>(() => {
  return hasRequestedReasoning.value
    ? props.info?.reasoning ?? ''
    : 'Model default'
})

const reasoningIconName = computed<string>(() => {
  const level = hasRequestedReasoning.value
    ? props.info?.reasoning ?? 'medium'
    : 'medium'

  return `SvgoThink${level.charAt(0).toUpperCase()}${level.slice(1)}`
})

const toolsLabel = computed<string>(() => {
  if (!props.info?.usedTools?.length) {
    return ''
  }

  return props.info.usedTools
    .map(tool => TOOL_LABELS[tool])
    .join(', ')
})

const toolsIconName = computed<string>(() => {
  if (props.info?.usedTools?.includes('deep_research')) {
    return 'lucide:telescope'
  }

  if (props.info?.usedTools?.includes('image_generation')) {
    return 'lucide:image-plus'
  }

  return 'lucide:globe'
})

const tokensLabel = computed<string>(() => {
  return props.info?.role === 'user'
    ? 'Tokens (input)'
    : 'Tokens (output)'
})

const voiceInputValue = computed<string>(() => {
  if (props.info?.voiceCost === undefined) {
    return ''
  }

  const cost = formatMessageCost(props.info.voiceCost, true)
  const duration = formatVoiceInputDuration(props.info.voiceSeconds ?? 0)

  return `${cost} (${duration})`
})

const voiceInputTitle = computed<string>(() => {
  const models = props.info?.voiceModels ?? []

  return models.length
    ? `Dictated with ${models.join(', ')}`
    : 'Dictated with voice input'
})

const readAloudValue = computed<string>(() => {
  const cost = formatMessageCost(props.info?.readAloudCost ?? 0, true)
  const duration = formatVoiceInputDuration(props.info?.readAloudSeconds ?? 0)

  return `${cost} (${duration})`
})

const readAloudTitle = computed<string>(() => {
  const models = (props.info?.readAloudModels ?? []).map((id) => {
    return findReadAloudModel(id)?.name ?? id
  })

  return `Read with ${models.join(', ')}`
})

const hasCostInfo = computed<boolean>(() => {
  return (
    props.info?.cost !== undefined
    || props.info?.voiceCost !== undefined
    || props.info?.readAloudCost !== undefined
    || props.info?.costToMessage !== undefined
    || props.info?.chatTotalCost !== undefined
    || props.info?.searchCost !== undefined
    || props.info?.searchUnits !== undefined
  )
})

const hasEstimatedCost = computed<boolean>(() => {
  return (
    !!props.info?.costIsEstimated
    || !!props.info?.costToMessageIsEstimated
    || !!props.info?.chatTotalCostIsEstimated
    || props.info?.searchCost !== undefined
    || props.info?.voiceCost !== undefined
    || props.info?.readAloudCost !== undefined
  )
})

const searchRowLabel = computed<string>(() => {
  const provider = props.info?.searchProvider

  if (!provider) {
    return 'Web search'
  }

  const meta = providerMeta[provider]

  return `Web search (${meta?.shortLabel ?? meta?.label ?? provider})`
})

const searchGroundingLabel = computed<string>(() => {
  const units = formatSearchGroundingUnits(
    props.info?.searchUnits,
    props.info?.searchBillingUnit,
  )

  if (props.info?.searchCost === undefined) {
    return units
  }

  const cost = formatMessageCost(props.info.searchCost, true)

  return units ? `${cost} (${units})` : cost
})

const bubbleEl = computed<HTMLElement | null>(() => {
  if (!props.anchorEl) return null

  return props.anchorEl.querySelector<HTMLElement>('.js-chat-bubble')
    ?? props.anchorEl
})

const hasCopyText = computed<boolean>(() => {
  return typeof props.copyText === 'string' && props.copyText.length > 0
})

function useCopiedState() {
  const justCopied = shallowRef<boolean>(false)
  let timeoutId: ReturnType<typeof setTimeout> | null = null

  function trigger() {
    justCopied.value = true

    if (timeoutId) {
      clearTimeout(timeoutId)
    }

    timeoutId = setTimeout(() => {
      justCopied.value = false
      timeoutId = null
    }, 2000)
  }

  function reset() {
    justCopied.value = false

    if (timeoutId) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
  }

  return { justCopied, trigger, reset }
}

const richCopyState = useCopiedState()
const markdownCopyState = useCopiedState()

const copyIconName = computed<string>(() => {
  return richCopyState.justCopied.value ? 'lucide:check' : 'lucide:copy'
})

const copyLabel = computed<string>(() => {
  return richCopyState.justCopied.value ? 'Copied!' : 'Copy'
})

const copyMarkdownIconName = computed<string>(() => {
  return markdownCopyState.justCopied.value
    ? 'lucide:check'
    : 'lucide:file-code'
})

const copyMarkdownLabel = computed<string>(() => {
  return markdownCopyState.justCopied.value
    ? 'Copied!'
    : 'Copy as Markdown'
})

const { copyRich, copyPlain } = useMessageCopy()

function extractRenderedHtml(): string {
  const nodes = bubbleEl.value?.querySelectorAll<HTMLElement>(
    '.js-message-text',
  )

  if (!nodes || nodes.length === 0) {
    return ''
  }

  return cleanClipboardHtml(
    Array.from(nodes).map(node => node.innerHTML).join('\n'),
  )
}

async function onCopy() {
  if (!props.copyText) return

  const succeeded = await copyRich({
    html: extractRenderedHtml(),
    text: markdownToPlainText(props.copyText),
  })

  if (!succeeded) {
    useErrorMessage('Failed to copy message')

    return
  }

  richCopyState.trigger()
}

async function onCopyMarkdown() {
  if (!props.copyText) return

  const succeeded = await copyPlain(props.copyText)

  if (!succeeded) {
    useErrorMessage('Failed to copy message')

    return
  }

  markdownCopyState.trigger()
}

const { isOpen: isSidePanelOpen } = useSidePanel()

async function waitForSidePanelLayout() {
  await new Promise((resolve) => {
    requestAnimationFrame(resolve)
  })

  const shellTransitions = document.querySelector('.side-panel-inset')
    ?.getAnimations()
    .filter((animation) => {
      return 'transitionProperty' in animation
        && animation.transitionProperty === 'margin-right'
    }) ?? []

  await Promise.allSettled(shellTransitions.map((animation) => {
    return animation.finished
  }))
}

onMounted(async () => {
  await nextTick()

  if (isSidePanelOpen.value) {
    await waitForSidePanelLayout()
  }

  positionMenu()
})

function positionMenu() {
  if (!props.anchorEl || !menu.value) return

  const anchorRect = props.anchorEl.getBoundingClientRect()
  const bubbleRect
    = (bubbleEl.value ?? props.anchorEl).getBoundingClientRect()
  const menuHeight = menu.value.offsetHeight
  const menuWidth = menu.value.offsetWidth
  const gap = 4
  const edgeMargin = 16
  const rightMin = anchorRect.right - window.innerWidth + edgeMargin
  const rightMax = anchorRect.right - menuWidth - edgeMargin
  const right = Math.min(
    Math.max(anchorRect.right - bubbleRect.right, rightMin),
    rightMax,
  )
  const spaceBelow
    = window.innerHeight - bubbleRect.bottom

  if (spaceBelow >= menuHeight + gap + edgeMargin) {
    menuStyle.value = {
      top: `${bubbleRect.bottom - anchorRect.top + gap}px`,
      right: `${right}px`,
      maxHeight: `${spaceBelow - gap - edgeMargin}px`,
    }

    return
  }

  if (bubbleRect.top >= menuHeight + gap + edgeMargin) {
    menuStyle.value = {
      bottom: `${anchorRect.bottom - bubbleRect.top + gap}px`,
      right: `${right}px`,
      maxHeight: `${bubbleRect.top - gap - edgeMargin}px`,
    }

    return
  }

  const desiredTop = props.pointer
    ? props.pointer.y + gap
    : window.innerHeight - menuHeight - edgeMargin
  const clampedTop = Math.max(
    edgeMargin,
    Math.min(
      Math.max(desiredTop, edgeMargin),
      window.innerHeight - menuHeight - edgeMargin,
    ),
  )
  const availableHeight = window.innerHeight - edgeMargin - clampedTop
  const bubbleWidth = bubbleRect.right - bubbleRect.left

  if (props.pointer && bubbleWidth >= menuWidth) {
    const desiredLeft = props.pointer.x
    const clampedLeft = Math.min(
      Math.max(desiredLeft, bubbleRect.left),
      bubbleRect.right - menuWidth,
    )

    menuStyle.value = {
      top: `${clampedTop - anchorRect.top}px`,
      left: `${clampedLeft - anchorRect.left}px`,
      maxHeight: `${availableHeight}px`,
    }

    return
  }

  menuStyle.value = {
    top: `${clampedTop - anchorRect.top}px`,
    right: `${right}px`,
    maxHeight: `${availableHeight}px`,
  }
}

function dismiss() {
  emit('close')
}

function onBranch() {
  if (!props.messageId) return

  emit('branch', props.messageId)
  emit('close')
}

function onDelete() {
  if (!props.messageId) return

  emit('delete', props.messageId)
  emit('close')
}

function onAddToProjectMemory() {
  emit('addToProjectMemory')
  emit('close')
}

/** Reading starts inside this press, or the browser blocks the sound. */
function onReadAloud() {
  if (!props.messageId) return

  emit('readAloud', props.messageId)
  emit('close')
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    dismiss()
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  pointerDownTime = Date.now()
  pointerDownX = event.clientX
  pointerDownY = event.clientY
}

function onDocumentPointerUp(event: PointerEvent) {
  const elapsed = Date.now() - pointerDownTime

  if (elapsed > 300) return

  const target = event.target as HTMLElement

  if (menu.value?.contains(target)) return

  const dx = Math.abs(event.clientX - pointerDownX)
  const dy = Math.abs(event.clientY - pointerDownY)

  if (dx > POINTER_MOVE_THRESHOLD_PX || dy > POINTER_MOVE_THRESHOLD_PX) return

  if (bubbleEl.value?.contains(target)) {
    const selection = window.getSelection()

    if (selection && !selection.isCollapsed) return
  }

  event.preventDefault()
  event.stopImmediatePropagation()
  swallowNextClick()
  dismiss()
}

// Guarantees the mount-time suppressImagePreview() is matched by exactly
// one release, no matter which of the paths below (swallowed click,
// pointerdown/backstop cleanup, or plain unmount) gets there first.
function releaseGuardOnce() {
  if (hasReleasedGuard) return

  hasReleasedGuard = true
  releaseImagePreview()
}

function swallowNextClick() {
  isSwallowScheduled = true
  cancelSwallowedClick?.()

  function onClick(event: Event) {
    // Third-party libraries can dispatch untrusted synthetic clicks at
    // arbitrary times (e.g. web-haptics' debug-mode toggle fires one as
    // a side effect of playing feedback on message selection). Since this
    // listener swallows only the NEXT click it sees, a stray synthetic
    // click here would consume it instead of the real trailing click of
    // this dismiss gesture, letting that real click through unguarded.
    if (!event.isTrusted) return

    event.preventDefault()
    event.stopImmediatePropagation()
    cleanup()
  }

  function onPointerDown() {
    cleanup()
  }

  // Releasing on the next pointerdown (a new interaction starting) is a
  // deliberate trade-off: it avoids over-swallowing a legitimate click that
  // follows quickly, at the cost of a narrow window where an unrelated
  // touch starting before this gesture's delayed synthetic click arrives
  // would let that click through unswallowed. The backstop timer bounds
  // the same window if no pointerdown happens at all.
  function cleanup() {
    document.removeEventListener('click', onClick, { capture: true })
    document.removeEventListener('pointerdown', onPointerDown, {
      capture: true,
    })
    clearTimeout(backstopTimer)
    cancelSwallowedClick = null
    releaseGuardOnce()
  }

  const backstopTimer = setTimeout(cleanup, SWALLOWED_CLICK_BACKSTOP_MS)

  document.addEventListener('click', onClick, { capture: true })
  document.addEventListener('pointerdown', onPointerDown, { capture: true })
  cancelSwallowedClick = cleanup
}

function onDocumentContextMenu(event: Event) {
  const target = event.target as HTMLElement

  if (bubbleEl.value?.contains(target)) return

  dismiss()
}

function onSelectionChange() {
  const selection = window.getSelection()

  isTextSelecting.value = !!selection && !selection.isCollapsed
}

onMounted(() => {
  suppressImagePreview()
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('pointerup', onDocumentPointerUp)
  document.addEventListener('contextmenu', onDocumentContextMenu)
  document.addEventListener('selectionchange', onSelectionChange)
  onSelectionChange()
})

onUnmounted(() => {
  // Only release immediately when no swallow was ever scheduled for this
  // instance — if one was, its own cleanup() releases the guard once the
  // swallowed click (or the backstop) actually resolves, since this
  // component can unmount well before that. isSwallowScheduled (unlike
  // cancelSwallowedClick) stays true even after the swallow resolves, so
  // this check can't race with cleanup() already having run.
  if (!isSwallowScheduled) {
    releaseGuardOnce()
  }

  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('pointerup', onDocumentPointerUp)
  document.removeEventListener('contextmenu', onDocumentContextMenu)
  document.removeEventListener('selectionchange', onSelectionChange)
  richCopyState.reset()
  markdownCopyState.reset()
})
</script>
