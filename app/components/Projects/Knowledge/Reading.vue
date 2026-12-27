<template>
  <section
    class="grid gap-2"
    data-testid="knowledge-reading"
  >
    <h4 class="text-sm font-semibold">
      Read with a model
    </h4>
    <div
      v-if="ownRun && ownRun.phase !== 'paused'"
      class="grid gap-3"
      data-testid="knowledge-reading-running"
    >
      <progress
        class="progress progress-accent w-full"
        :value="isCounted ? ownRun.readPages : undefined"
        :max="isCounted ? pageCount : undefined"
        aria-label="Reading progress"
        :aria-valuetext="progressText"
        data-testid="knowledge-reading-progress"
      />
      <p
        class="text-sm"
        role="status"
        data-testid="knowledge-reading-status"
      >
        {{ progressText }}
      </p>
      <p class="text-sm text-base-content/70">
        You can close this window. Keep the project page open until it ends.
      </p>
      <div v-if="ownRun.phase !== 'saving' && !ownRun.isStopping">
        <UiButton
          mode="neutral"
          outline
          size="sm"
          icon-name="lucide:square"
          text="Stop"
          normal-case
          class="hitslop"
          data-testid="knowledge-reading-stop"
          @click="emit('stop')"
        />
      </div>
    </div>
    <div
      v-else-if="ownRun"
      class="grid gap-4"
      data-testid="knowledge-reading-paused"
    >
      <div
        role="alert"
        class="alert alert-soft !items-start"
        :class="ownRun.error ? 'alert-error' : 'alert-warning'"
      >
        <Icon
          name="lucide:circle-alert"
          size="20"
          class="mt-0.5 shrink-0"
        />
        <div class="grid min-w-0 gap-1">
          <p class="break-words font-bold">{{ pausedTitle }}</p>
          <p
            v-if="ownRun.error && errorDetails"
            class="break-words text-sm"
          >
            {{ errorDetails }}
          </p>
          <p class="break-words text-sm">{{ pausedText }}</p>
        </div>
      </div>
      <template v-if="canContinue">
        <ProjectsKnowledgeReadingModelButton
          :model="model"
          :disabled="disabled"
          @select="emit('pick-model', $event)"
        />
        <p
          class="text-sm text-base-content/70"
          data-testid="knowledge-reading-cost"
        >
          {{ model.seesImages ? costText : noVisionText }}
        </p>
      </template>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-4">
        <UiButton
          v-if="canContinue"
          size="sm"
          normal-case
          :text="continueText"
          :disabled="!model.seesImages || disabled"
          class="hitslop"
          data-testid="knowledge-reading-continue"
          @click="emit('resume')"
        />
        <UiButton
          v-if="isSaveVisible"
          mode="neutral"
          outline
          size="sm"
          normal-case
          :text="saveText"
          :disabled="disabled"
          class="hitslop"
          data-testid="knowledge-reading-save"
          @click="emit('save')"
        />
        <UiCountdownButton
          ref="discardButton"
          text="Discard"
          action-text="Discarding the text that was read"
          icon-name="lucide:trash-2"
          :icon-size="16"
          size="sm"
          outline
          class="hitslop"
          data-testid="knowledge-reading-discard"
          @confirm="emit('discard')"
        />
      </div>
    </div>
    <template v-else>
      <p
        class="text-sm text-base-content/70"
        data-testid="knowledge-reading-intro"
      >
        {{ introText }}
      </p>
      <template v-if="isRead">
        <pre
          v-if="shownText !== null"
          class="
            max-h-60 overflow-y-auto whitespace-pre-wrap break-words
            rounded-box bg-base-200/60 p-3 font-sans text-sm
          "
          tabindex="0"
          aria-label="Text of this file"
          data-testid="knowledge-reading-text"
        >{{ shownText }}</pre>
        <p
          v-if="textError"
          role="alert"
          class="text-sm text-error"
          data-testid="knowledge-reading-text-error"
        >
          {{ textError }}
        </p>
      </template>
      <ProjectsKnowledgeReadingModelButton
        :model="model"
        :disabled="disabled"
        @select="emit('pick-model', $event)"
      />
      <p
        class="text-sm text-base-content/70"
        data-testid="knowledge-reading-cost"
      >
        {{ model.seesImages ? costText : noVisionText }}
      </p>
      <div
        v-if="isRead || model.seesImages"
        class="flex flex-wrap items-center gap-x-3 gap-y-4"
      >
        <UiButton
          v-if="model.seesImages"
          :mode="isRead ? 'neutral' : 'primary'"
          :outline="isRead"
          size="sm"
          icon-name="lucide:scan-text"
          :text="startText"
          normal-case
          :disabled="disabled || run !== null"
          class="hitslop"
          data-testid="knowledge-reading-start"
          @click="emit('start')"
        />
        <UiButton
          v-if="isRead"
          mode="neutral"
          ghost
          size="sm"
          :text="shownText === null ? 'Show the text' : 'Hide the text'"
          normal-case
          :disabled="isLoadingText"
          class="hitslop"
          data-testid="knowledge-reading-toggle-text"
          @click="toggleText"
        />
      </div>
      <p
        v-if="run"
        class="text-sm text-base-content/70"
        data-testid="knowledge-reading-other"
      >
        {{ run.itemName }} is not finished yet. Finish it first.
      </p>
    </template>
  </section>
</template>

<script setup lang="ts">
import type { ModelSelection } from '#shared/types/model-selection.d'
import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import type {
  KnowledgeReadingCost,
} from '#shared/utils/project-knowledge-reading'
import {
  estimateKnowledgeReadingCost,
  getKnowledgeReadingKind,
} from '#shared/utils/project-knowledge-reading'
import { formatCostUsd } from '#shared/utils/prompt-cache-estimate'
import type {
  KnowledgeReadingModel,
  KnowledgeReadingRun,
} from '~/types/knowledge-ui.d'
import type {
  KnowledgeItemTextResult,
  ProjectKnowledgeOutcome,
} from '~/types/project-knowledge.d'

const CENT_USD = 0.01

const props = defineProps<{
  item: KnowledgeItem
  model: KnowledgeReadingModel
  run: Readonly<KnowledgeReadingRun> | null
  disabled?: boolean
  getItemText: (
    id: string,
  ) => Promise<ProjectKnowledgeOutcome<KnowledgeItemTextResult>>
}>()

const emit = defineEmits<{
  'start': []
  'stop': []
  'resume': []
  'pick-model': [selection: ModelSelection]
  'save': []
  'discard': []
}>()

const { describeKeyOwner } = useKeyAccess()
const discardButton = useTemplateRef<{ cancel: () => void }>('discardButton')
const shownText = shallowRef<string | null>(null)
const textError = shallowRef<string | null>(null)
const isLoadingText = shallowRef<boolean>(false)

const isImage = computed<boolean>(() => {
  return getKnowledgeReadingKind(props.item) === 'image'
})

const isRead = computed<boolean>(() => {
  return props.item.extractor === 'transcribed'
})

const ownRun = computed<Readonly<KnowledgeReadingRun> | null>(() => {
  return props.run?.itemId === props.item.id ? props.run : null
})

const pageCount = computed<number>(() => {
  if (isImage.value) {
    return 1
  }

  return ownRun.value?.totalPages ?? props.item.pageCount ?? 0
})

const missingPages = computed<number>(() => {
  return Math.max(0, pageCount.value - (ownRun.value?.readPages ?? 0))
})

const isCounted = computed<boolean>(() => {
  return ownRun.value?.phase === 'reading' && !isImage.value
})

const canContinue = computed<boolean>(() => {
  return missingPages.value > 0 && !ownRun.value?.fullLimit
})

const isSaveVisible = computed<boolean>(() => {
  return !!ownRun.value && ownRun.value.savablePages > 0
})

const makeRoomText = computed<string>(() => {
  return ownRun.value?.fullLimit === 'storage'
    ? 'delete files you do not need'
    : 'remove something from the project'
})

function formatPages(count: number): string {
  return `${count} ${count === 1 ? 'page' : 'pages'}`
}

const spentText = computed<string>(() => {
  const cost = ownRun.value?.costUsd

  return cost ? `, ${formatCostUsd(cost)} so far` : ''
})

const progressText = computed<string>(() => {
  const phase = ownRun.value?.phase

  if (phase === 'opening') {
    return 'Opening the file'
  }

  if (phase === 'saving') {
    return 'Saving the text'
  }

  if (ownRun.value?.isStopping) {
    return 'Stopping. The pages that were already sent come in first, so you '
      + 'do not pay for them twice.'
  }

  if (isImage.value) {
    return `${ownRun.value?.modelName} is looking at the image`
  }

  return `${ownRun.value?.readPages ?? 0} of ${formatPages(pageCount.value)} `
    + `read${spentText.value}`
})

const pausedTitle = computed<string>(() => {
  if (ownRun.value?.error) {
    return ownRun.value.error.message || 'The file could not be read'
  }

  if (ownRun.value?.fullLimit) {
    return ownRun.value.fullLimit === 'storage'
      ? 'Your file storage has no room for more text'
      : 'This project has no room for more text'
  }

  if (isImage.value) {
    return missingPages.value > 0
      ? 'The image was not read'
      : 'The image was read'
  }

  return `${ownRun.value?.readPages ?? 0} of ${formatPages(pageCount.value)} read`
})

const errorDetails = computed<string | undefined>(() => {
  return ownRun.value?.error
    ? describeKnowledgeFailureDetails(ownRun.value.error)
    : undefined
})

const fullText = computed<string>(() => {
  const readPages = ownRun.value?.readPages ?? 0
  const savablePages = ownRun.value?.savablePages ?? 0

  if (readPages === 0) {
    return `Nothing was sent. To read this file, first ${makeRoomText.value}.`
  }

  if (savablePages === 0) {
    return 'The text that was read has no room and is not saved yet'
      + `${spentText.value}. To save it, first ${makeRoomText.value}.`
  }

  return `The text of ${formatPages(savablePages)} fits and is not saved yet`
    + `${spentText.value}. Save it without the rest, or first `
    + `${makeRoomText.value}.`
})

const pausedText = computed<string>(() => {
  const readPages = ownRun.value?.readPages ?? 0

  if (ownRun.value?.fullLimit) {
    return fullText.value
  }

  if (readPages === 0) {
    return 'Nothing was saved. You can try again.'
  }

  if (!ownRun.value?.hasText) {
    return 'There is nothing to save.'
  }

  if (missingPages.value === 0) {
    return 'The text is not saved yet.'
  }

  return `The text of ${formatPages(readPages)} is not saved yet`
    + `${spentText.value}. Read the rest, or save it without the missing `
    + `${missingPages.value === 1 ? 'page' : 'pages'}.`
})

const continueText = computed<string>(() => {
  const readPages = ownRun.value?.readPages ?? 0

  if (isImage.value || readPages === 0) {
    return 'Try again'
  }

  return missingPages.value === 1
    ? 'Read the other page'
    : `Read the other ${formatPages(missingPages.value)}`
})

const saveText = computed<string>(() => {
  const savablePages = ownRun.value?.savablePages ?? 0

  return isImage.value || savablePages === pageCount.value
    ? 'Save the text'
    : `Save ${formatPages(savablePages)}`
})

const introText = computed<string>(() => {
  if (isRead.value) {
    return 'A model wrote this text from the '
      + `${isImage.value ? 'image' : 'pages'}, so it can have mistakes.`
  }

  return isImage.value
    ? `${props.model.name} can describe this image and write down its text, `
    + 'so search and models that do not see images can use it.'
    : `${props.model.name} can look at each page and write down its text, so `
      + 'every model and the search can use this file.'
})

const noVisionText = computed<string>(() => {
  return `${props.model.name} does not see images. Pick a model that does to `
    + 'read this file.'
})

function formatCostRange(cost: KnowledgeReadingCost): string {
  if (cost.high < CENT_USD) {
    return 'for less than $0.01'
  }

  return cost.low < CENT_USD
    ? `for up to ${formatCostUsd(cost.high)}`
    : `for about ${formatCostUsd(cost.low)} to ${formatCostUsd(cost.high)}`
}

const costText = computed<string>(() => {
  const isRest = !!ownRun.value?.readPages
  const pages = ownRun.value ? missingPages.value : pageCount.value
  const cost = pages === 0
    ? null
    : estimateKnowledgeReadingCost({
      pages,
      inputPrice: props.model.inputPrice,
      outputPrice: props.model.outputPrice,
    })
  const subject = isRest
    ? `The other ${pages === 1 ? 'page goes' : 'pages go'}`
    : `The ${isImage.value ? 'image goes' : 'pages go'}`
  const recipient = `${subject} to ${props.model.recipientName} on `
    + describeKeyOwner(props.model.keyOwnerId)

  return cost === null
    ? `${recipient}. The price of this model is not known.`
    : `${recipient}, ${formatCostRange(cost)}.`
})

const startText = computed<string>(() => {
  if (isImage.value) {
    return isRead.value ? 'Read the image again' : 'Read the image'
  }

  const pages = pageCount.value > 0 ? formatPages(pageCount.value) : 'the pages'

  return isRead.value ? `Read ${pages} again` : `Read ${pages}`
})

async function toggleText() {
  if (shownText.value !== null) {
    shownText.value = null

    return
  }

  const itemId = props.item.id

  isLoadingText.value = true
  textError.value = null

  const outcome = await props.getItemText(itemId)

  isLoadingText.value = false

  if (itemId !== props.item.id) {
    return
  }

  if (!outcome.ok) {
    textError.value = outcome.parsed.message || 'Failed to load the text'

    return
  }

  shownText.value = outcome.result.text
}

function cancelDiscard() {
  discardButton.value?.cancel()
}

defineExpose({ cancelDiscard })

watch(() => [props.item.id, props.item.updatedAt], () => {
  shownText.value = null
  textError.value = null
})
</script>
