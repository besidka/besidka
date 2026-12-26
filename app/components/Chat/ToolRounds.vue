<template>
  <div
    v-if="view"
    class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-base-content/70"
    :class="{
      '[--block-trim-bottom:0.375rem] [--block-trim-top:0.375rem]':
        isWorking(view.kind),
    }"
    role="status"
    aria-live="polite"
    data-testid="chat-tool-rounds"
  >
    <span
      v-if="view.kind === 'running'"
      class="inline-flex items-center gap-2"
      data-testid="chat-tool-rounds-running"
    >
      <span
        class="loading loading-dots loading-xs"
        aria-hidden="true"
      />
      Working through a long task · round {{ view.round }} of
      {{ view.maxRounds }}
    </span>
    <span
      v-else-if="view.kind === 'background'"
      class="inline-flex items-center gap-2"
      data-testid="chat-tool-rounds-background"
    >
      <span
        class="loading loading-dots loading-xs"
        aria-hidden="true"
      />
      Working in the background · round {{ view.round }} of
      {{ view.maxRounds }}
    </span>
    <span
      v-else-if="view.kind === 'stopping'"
      class="inline-flex items-center gap-2"
      data-testid="chat-tool-rounds-stopping"
    >
      <span
        class="loading loading-dots loading-xs"
        aria-hidden="true"
      />
      Stopping the background task
    </span>
    <template v-else-if="view.kind === 'paused'">
      <span data-testid="chat-tool-rounds-paused">
        <template v-if="view.note">
          {{ view.note }}
        </template>
        <template v-else>
          Paused after round {{ view.round }} of {{ view.maxRounds }}.
        </template>
      </span>
      <button
        type="button"
        class="btn btn-sm btn-soft hitslop"
        data-testid="chat-tool-rounds-continue"
        @click="view.canRunNextRound
          ? controller?.continueRound()
          : controller?.continueAsNewMessage()"
      >
        Continue
      </button>
    </template>
    <template v-else>
      <span data-testid="chat-tool-rounds-limit">
        This task used all {{ view.maxRounds }} rounds one message can run.
      </span>
      <button
        type="button"
        class="btn btn-sm btn-soft hitslop"
        data-testid="chat-tool-rounds-continue-new"
        @click="controller?.continueAsNewMessage()"
      >
        Continue
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import {
  describeBackgroundPause,
  isBackgroundRunActive,
} from '#shared/utils/background-tasks'
import {
  TOOL_ROUNDS_PER_MESSAGE,
  readEndingToolBudget,
} from '#shared/utils/tool-rounds'

type ToolRoundsView
  = | { kind: 'running', round: number, maxRounds: number }
    | { kind: 'background', round: number, maxRounds: number }
    | { kind: 'stopping' }
    | {
      kind: 'paused'
      round: number
      maxRounds: number
      note: string | null
      /** False when that round already started and its result is lost. */
      canRunNextRound: boolean
    }
    | { kind: 'limit', round: number, maxRounds: number }

const props = defineProps<{
  message: UIMessage
  isLast: boolean
}>()

const controller = useToolRoundController()

function isWorking(kind: ToolRoundsView['kind']): boolean {
  return kind === 'running' || kind === 'background' || kind === 'stopping'
}

const view = computed<ToolRoundsView | null>(() => {
  if (!controller || !props.isLast) {
    return null
  }

  const activeRound = controller.activeRound.value

  if (controller.isRequestActive.value) {
    return activeRound > 0
      ? {
        kind: 'running',
        round: activeRound,
        maxRounds: TOOL_ROUNDS_PER_MESSAGE,
      }
      : null
  }

  const run = controller.backgroundRun.value
  const ownRun = run?.messageId === props.message.id ? run : null

  if (isBackgroundRunActive(ownRun?.status)) {
    return {
      kind: 'background',
      round: Math.max(ownRun?.round ?? 1, 1),
      maxRounds: TOOL_ROUNDS_PER_MESSAGE,
    }
  }

  const budget = readEndingToolBudget(props.message.parts)

  if (!budget) {
    return null
  }

  if (budget.round >= budget.maxRounds) {
    return { kind: 'limit', round: budget.round, maxRounds: budget.maxRounds }
  }

  const isRoundMissing = ownRun !== null
    && ownRun.status === 'stopped'
    && ownRun.round > budget.round

  if (isRoundMissing && controller.isBackgroundStopping.value) {
    return { kind: 'stopping' }
  }

  const next = { messageId: props.message.id, round: budget.round + 1 }

  if (!controller.isWaitingForUser.value && controller.isRequested(next)) {
    return null
  }

  const latestRun = ownRun && ownRun.round >= budget.round ? ownRun : null

  return {
    kind: 'paused',
    round: budget.round,
    maxRounds: budget.maxRounds,
    note: latestRun ? describeBackgroundPause(latestRun) : null,
    canRunNextRound: !isRoundMissing && latestRun?.status !== 'failed',
  }
})
</script>
