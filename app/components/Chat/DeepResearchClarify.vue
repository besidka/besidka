<template>
  <ChatMessage role="assistant">
    <div
      v-if="showLoading && !clarification"
      data-testid="research-clarify-loading"
      class="
        flex items-center gap-2 text-xs font-medium text-base-content/70
        py-1.5
      "
    >
      <SvgoLoader class="size-3.5" />
      <span>Preparing research questions…</span>
    </div>
    <form
      v-else-if="clarification"
      data-testid="research-clarify-form"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <div class="flex items-center gap-2 pt-1.5 text-xs font-medium text-base-content/90">
        <Icon name="lucide:telescope" class="size-4 text-accent" />
        <span>A few questions before I start researching</span>
      </div>
      <p
        v-if="clarification.note"
        class="text-sm text-base-content/80"
      >
        {{ clarification.note }}
      </p>
      <div
        v-for="question in clarification.questions"
        :key="question.id"
        :data-testid="`research-clarify-question-${question.id}`"
        class="flex flex-col gap-2"
      >
        <label class="text-xs font-medium text-base-content/90">
          {{ question.question }}
        </label>
        <div
          v-if="question.kind === 'choice'"
          class="flex flex-wrap gap-3"
        >
          <button
            v-for="option in question.options"
            :key="option"
            type="button"
            :data-testid="`research-clarify-option-${question.id}-${option}`"
            class="btn btn-sm hitslop h-auto min-h-8 max-w-full py-1 text-left whitespace-normal pointer-coarse:min-h-12"
            :class="{
              'btn-primary': isChoiceSelected(question.id, option),
              'btn-outline': !isChoiceSelected(question.id, option),
            }"
            :disabled="isSubmitting"
            @click="selectChoice(question.id, option)"
          >
            {{ option }}
          </button>
        </div>
        <input
          v-else
          type="text"
          :data-testid="`research-clarify-text-${question.id}`"
          class="input input-sm w-full"
          :placeholder="question.placeholder || 'Type your answer'"
          :value="answers[question.id] || ''"
          :disabled="isSubmitting"
          @input="onTextInput(question.id, $event)"
        >
      </div>
      <div class="flex items-center justify-end gap-3">
        <button
          type="button"
          data-testid="research-clarify-skip"
          class="btn btn-ghost btn-sm hitslop"
          :disabled="isSubmitting"
          @click="onSkip"
        >
          Skip
        </button>
        <button
          type="submit"
          data-testid="research-clarify-submit"
          class="btn btn-accent btn-sm hitslop"
          :disabled="isSubmitting"
        >
          <SvgoLoader
            v-if="isSubmitting"
            class="size-3.5"
          />
          {{ submitLabel }}
        </button>
      </div>
    </form>
  </ChatMessage>
</template>

<script setup lang="ts">
import type {
  ResearchClarificationResponse,
  ResearchAnswer,
} from '#shared/types/research.d'

const props = withDefaults(defineProps<{
  clarification?: ResearchClarificationResponse | null
  loading?: boolean
  submitLabel?: string
}>(), {
  submitLabel: 'Start research',
})

const emit = defineEmits<{
  submit: [answers: ResearchAnswer[]]
  skip: []
}>()

const answers = reactive<Record<string, string>>({})
const choiceSelections = reactive<Record<string, string[]>>({})
const isSubmitting = shallowRef<boolean>(false)
const showLoading = shallowRef<boolean>(false)
let loadingDelayTimeoutId: ReturnType<typeof setTimeout> | undefined

watch(() => props.loading, (loading) => {
  if (loadingDelayTimeoutId !== undefined) {
    clearTimeout(loadingDelayTimeoutId)
    loadingDelayTimeoutId = undefined
  }

  if (!loading) {
    showLoading.value = false

    return
  }

  loadingDelayTimeoutId = setTimeout(() => {
    showLoading.value = true
  }, 300)
}, { immediate: true })

onUnmounted(() => {
  if (loadingDelayTimeoutId !== undefined) {
    clearTimeout(loadingDelayTimeoutId)
  }
})

function isChoiceSelected(questionId: string, option: string): boolean {
  return choiceSelections[questionId]?.includes(option) ?? false
}

function selectChoice(questionId: string, option: string) {
  const selected = choiceSelections[questionId] ?? []

  choiceSelections[questionId] = selected.includes(option)
    ? selected.filter(existing => existing !== option)
    : [...selected, option]
}

function onTextInput(questionId: string, event: Event) {
  const target = event.target as HTMLInputElement

  answers[questionId] = target.value
}

function buildAnswers(): ResearchAnswer[] {
  if (!props.clarification) {
    return []
  }

  return props.clarification.questions
    .map((question) => {
      const answer = question.kind === 'choice'
        ? (choiceSelections[question.id] ?? []).join(', ')
        : answers[question.id]?.trim() || ''

      return {
        id: question.id,
        question: question.question,
        answer,
      }
    })
    .filter((answer) => {
      return Boolean(answer.answer.length)
    })
}

function onSubmit() {
  if (isSubmitting.value) {
    return
  }

  isSubmitting.value = true

  emit('submit', buildAnswers())
}

function onSkip() {
  if (isSubmitting.value) {
    return
  }

  isSubmitting.value = true

  emit('skip')
}
</script>
