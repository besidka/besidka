<template>
  <ChatMessage
    role="user"
    data-testid="research-topic"
    class="js-research-turn-anchor"
    :class="itemClass"
  >
    <p class="chat-markdown">
      {{ topic }}
    </p>
  </ChatMessage>
  <ChatDeepResearchStart
    v-if="answers"
    :class="itemClass"
    :topic="topic"
    :chat-slug="chatSlug"
    :answers="answers"
    :last-options="lastOptions"
    :reasoning="reasoning"
    @start="emit('start', $event)"
    @cancel="emit('cancel')"
  />
  <ChatDeepResearchClarify
    v-else
    :class="itemClass"
    submit-label="Continue"
    :clarification="clarification"
    :loading="isClarifying"
    @submit="emit('answer', $event)"
    @skip="emit('answer', [])"
  />
</template>

<script setup lang="ts">
import type { CustomResearchStartOptions } from '#shared/types/research-custom.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
  ResearchAnswer,
  ResearchClarificationResponse,
} from '#shared/types/research.d'

defineOptions({ inheritAttrs: false })

defineProps<{
  topic: string
  /** Missing on the page of a new chat. */
  chatSlug?: string
  clarification: ResearchClarificationResponse | null
  /** `null` until the questions are answered or skipped. */
  answers: ResearchAnswer[] | null
  isClarifying: boolean
  /** What the user accepted before a start that failed. */
  lastOptions?: CustomResearchStartOptions | null
  /** The level that the input shows. */
  reasoning?: ReasoningLevel
  /** The spacing of the page, which is not the same on every page. */
  itemClass?: string
}>()

const emit = defineEmits<{
  answer: [answers: ResearchAnswer[]]
  start: [options: CustomResearchStartOptions]
  cancel: []
}>()
</script>
