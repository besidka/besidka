<template>
  <div
    class="my-2.5 min-w-0 flex-1"
    :data-state="view.state"
    :data-failed="failed ? 'true' : 'false'"
    data-testid="reasoning-code-step"
  >
    <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <p
        class="min-w-0 break-words text-xs"
        :class="titleClass"
        data-testid="reasoning-code-step-title"
      >
        <ChatReasoningStepIcon
          :icon="icon ?? null"
          class="mr-1.5"
        />{{ title }}{{ pending ? '…' : '' }}
      </p>
      <button
        v-if="!pending"
        type="button"
        class="btn btn-link btn-xs hitslop min-h-6 px-0 pointer-fine:before:h-8 text-base-content/70"
        :aria-expanded="isPanelOpen"
        :aria-label="`Open code and output of ${title} in the side panel`"
        data-testid="reasoning-code-step-open"
        @click="onOpen"
      >
        Open
      </button>
    </div>
    <p
      v-if="reason"
      class="mt-0.5 line-clamp-2 break-words text-xs text-base-content/60"
      data-testid="reasoning-code-step-reason"
    >
      {{ reasonText }}
    </p>
    <details
      v-if="view.code"
      class="mt-1 text-xs pointer-coarse:mt-3"
      data-testid="reasoning-code-step-code"
      @toggle="onCodeToggle"
    >
      <summary
        class="
          cursor-pointer text-base-content/60
          pointer-coarse:min-h-12 pointer-coarse:content-center
        "
        :aria-label="`Code of ${title}`"
      >
        Code
      </summary>
      <pre
        tabindex="0"
        role="region"
        :aria-label="`${title}: code`"
        class="mt-1 max-h-40 overflow-auto whitespace-pre rounded-box bg-base-200 p-2 font-mono text-xs leading-relaxed"
        :data-highlighted="highlightedTokens ? 'true' : 'false'"
        data-testid="reasoning-code-step-code-text"
      ><code><template v-if="highlightedTokens"><span
        v-for="(token, tokenIndex) in highlightedTokens"
        :key="tokenIndex"
        :style="token.style"
      >{{ token.content }}</span></template><template
        v-else
      >{{ view.code }}</template></code></pre>
      <p
        v-if="view.codeTruncated"
        class="mt-1 text-xs text-warning"
        data-testid="reasoning-code-step-code-truncated"
      >
        {{ CODE_EXECUTION_CODE_TRUNCATED_NOTICE }}
      </p>
    </details>
    <details
      v-if="hasOutput"
      class="mt-1 text-xs"
      data-testid="reasoning-code-step-output"
    >
      <summary
        class="
          cursor-pointer text-base-content/60
          pointer-coarse:min-h-12 pointer-coarse:content-center
        "
        :aria-label="`Output of ${title}`"
      >
        Output
      </summary>
      <pre
        v-if="view.stdout"
        tabindex="0"
        role="region"
        :aria-label="`${title}: output`"
        class="mt-1 max-h-40 overflow-auto whitespace-pre rounded-box bg-base-200 p-2 font-mono text-xs leading-relaxed"
        data-testid="reasoning-code-step-stdout"
      >{{ view.stdout }}</pre>
      <pre
        v-if="view.stderr"
        tabindex="0"
        role="region"
        :aria-label="`${title}: errors`"
        class="mt-1 max-h-40 overflow-auto whitespace-pre rounded-box bg-base-200 p-2 font-mono text-xs leading-relaxed text-error"
        data-testid="reasoning-code-step-stderr"
      >{{ view.stderr }}</pre>
      <p
        v-if="view.stdoutTruncated || view.stderrTruncated"
        class="mt-1 text-xs text-warning"
        data-testid="reasoning-code-step-output-truncated"
      >
        {{ CODE_EXECUTION_STREAM_TRUNCATED_NOTICE }}
      </p>
      <p
        v-if="view.returnCode !== null"
        class="mt-1 text-xs text-base-content/60"
        data-testid="reasoning-code-step-exit-code"
      >
        Exit code {{ view.returnCode }}
      </p>
    </details>
  </div>
</template>

<script setup lang="ts">
import { LazyChatCodeExecutionDetail } from '#components'
import type { CodeExecutionView } from '#shared/utils/code-execution'
import type { CodeBlockToken } from '~/composables/chunked-code-highlight'
import type { ReasoningStepIcon } from '~/utils/reasoning-step-icons'
import {
  formatCodeExecutionStepReason,
  getCodeExecutionStepReason,
} from '~/utils/code-execution-ui'

const props = withDefaults(defineProps<{
  view: CodeExecutionView
  title: string
  pending: boolean
  failed?: boolean
  isReplyFinished?: boolean
  panelViewKey: string
  icon?: ReasoningStepIcon | null
}>(), {
  failed: false,
  isReplyFinished: false,
  icon: null,
})

const sidePanel = useSidePanel()
const colorMode = useColorMode()

const isCodeOpen = shallowRef<boolean>(false)
const highlightedByTheme = shallowRef<Record<string, CodeBlockToken[]>>({})
const highlightingThemes = new Set<string>()

const theme = computed<string>(() => {
  return colorMode.value === 'dark' ? CODE_THEME_DARK : CODE_THEME_LIGHT
})

const highlightedTokens = computed<CodeBlockToken[] | null>(() => {
  return highlightedByTheme.value[theme.value] ?? null
})

const reason = computed<string>(() => {
  return getCodeExecutionStepReason(
    props.view,
    props.pending,
    props.isReplyFinished,
  )
})

const reasonText = computed<string>(() => {
  return formatCodeExecutionStepReason(reason.value)
})

const hasOutput = computed<boolean>(() => {
  return !props.pending && (
    !!props.view.stdout
    || !!props.view.stderr
    || props.view.returnCode !== null
  )
})

const titleClass = computed<string | undefined>(() => {
  if (props.pending) {
    return 'skeleton skeleton-text reasoning-main-title-skeleton'
  }

  return props.failed ? 'text-error/80' : undefined
})

const isPanelOpen = computed<boolean>(() => {
  return sidePanel.isOpen.value
    && sidePanel.viewKey.value === props.panelViewKey
})

async function loadHighlightedTokens(
  code: string,
  language: string,
  themeName: string,
): Promise<CodeBlockToken[] | null> {
  try {
    const lines = await highlightCode(code, language, themeName)

    return toBlockTokens(lines, false)
  } catch {
    return null
  }
}

async function highlight() {
  const { code, language } = props.view
  const themeName = theme.value

  if (
    !import.meta.client
    || props.pending
    || !code
    || language === 'text'
    || highlightedByTheme.value[themeName]
    || highlightingThemes.has(themeName)
  ) {
    return
  }

  highlightingThemes.add(themeName)

  const tokens = await loadHighlightedTokens(code, language, themeName)

  highlightingThemes.delete(themeName)

  if (!tokens || props.view.code !== code) {
    return
  }

  highlightedByTheme.value = {
    ...highlightedByTheme.value,
    [themeName]: tokens,
  }
}

async function onCodeToggle(event: Event) {
  isCodeOpen.value = (event.target as HTMLDetailsElement).open

  if (!isCodeOpen.value) {
    return
  }

  await highlight()
}

watch(theme, async () => {
  if (!isCodeOpen.value) {
    return
  }

  await highlight()
})

watch(() => props.pending, async (isPending) => {
  if (isPending || !isCodeOpen.value) {
    return
  }

  await highlight()
})

watch(() => props.view.code, () => {
  highlightedByTheme.value = {}
})

function onOpen() {
  sidePanel.open({
    viewKey: props.panelViewKey,
    title: 'Code execution',
    mode: 'detail',
    component: LazyChatCodeExecutionDetail,
    props: { view: props.view },
  })
}
</script>
