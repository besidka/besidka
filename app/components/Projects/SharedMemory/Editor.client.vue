<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-shared-memory-modal modal modal-bottom sm:modal-middle"
      :aria-labelledby="headingId"
      data-testid="shared-memory-modal"
      @close="onModalClosed"
    >
      <div class="modal-box flex max-h-[90dvh] max-w-2xl flex-col">
        <div class="mb-4 flex shrink-0 items-start justify-between gap-3">
          <h3
            :id="headingId"
            class="min-w-0 break-words text-xl font-bold"
            data-testid="shared-memory-heading"
          >
            {{ entry ? 'Edit shared memory' : 'Add to project memory' }}
          </h3>
          <form method="dialog">
            <button
              class="btn btn-sm btn-circle btn-ghost hitslop"
              aria-label="Close"
              data-testid="shared-memory-close"
            >
              <Icon
                name="lucide:x"
                size="16"
              />
            </button>
          </form>
        </div>
        <div class="-me-2 min-h-0 flex-1 overflow-y-auto pe-2">
          <div class="grid gap-4">
            <p
              class="text-sm text-base-content/70"
              data-testid="shared-memory-notice"
            >
              Everybody in {{ projectName }} sees this text, and every chat in
              the project uses it. Check that nothing private is in it.
            </p>
            <div class="grid gap-1">
              <label
                class="text-sm font-semibold"
                :for="titleInputId"
              >
                Title
              </label>
              <input
                :id="titleInputId"
                v-model="draftTitle"
                type="text"
                class="input w-full rounded-lg"
                :class="{ 'input-error': isTitleOverLimit }"
                :aria-invalid="isTitleOverLimit"
                :disabled="isPending"
                placeholder="What is it about"
                data-testid="shared-memory-title-input"
                @input="saveError = null"
              >
              <p
                class="text-xs"
                :class="isTitleOverLimit ? 'text-error' : 'text-base-content/70'"
                data-testid="shared-memory-title-counter"
              >
                {{ title.length }} / {{ SHARED_MEMORY_LIMITS.maxTitleChars }}
              </p>
            </div>
            <div class="grid gap-1">
              <label
                class="text-sm font-semibold"
                :for="bodyInputId"
              >
                Text
              </label>
              <textarea
                :id="bodyInputId"
                ref="textarea"
                v-model="draftBody"
                class="
                  textarea textarea-bordered min-h-36 w-full
                  resize-none max-h-[50dvh] overflow-y-auto
                "
                :class="{ 'textarea-error': isBodyOverLimit }"
                :aria-invalid="isBodyOverLimit"
                :disabled="isPending"
                placeholder="What everybody in the project should know"
                data-testid="shared-memory-body-input"
                @input="saveError = null"
              />
              <p
                class="text-xs"
                :class="isBodyOverLimit ? 'text-error' : 'text-base-content/70'"
                data-testid="shared-memory-body-counter"
              >
                {{ bodyBytes }} / {{ SHARED_MEMORY_LIMITS.maxBodyBytes }} bytes
              </p>
            </div>
            <ProjectsSharedMemoryError
              v-if="saveError"
              :error="saveError"
            />
          </div>
        </div>
        <div class="mt-4 flex shrink-0 justify-end gap-3">
          <UiButton
            mode="neutral"
            ghost
            size="sm"
            text="Cancel"
            normal-case
            class="hitslop"
            :disabled="isPending"
            data-testid="shared-memory-cancel"
            @click="open = false"
          />
          <UiButton
            size="sm"
            normal-case
            class="hitslop"
            :text="saveText"
            :disabled="isSaveDisabled"
            data-testid="shared-memory-save"
            @click="save"
          />
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button>Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { SharedMemoryEntry } from '#shared/types/project-shared-memory.d'
import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import type { SharedMemoryError } from '~/composables/project-shared-memory'
import { SHARED_MEMORY_LIMITS } from '#shared/utils/project-shared-memory'

const props = withDefaults(defineProps<{
  projectId: string
  projectName: string
  /** Null adds a new entry. */
  entry?: SharedMemoryEntry | null
  /** The text to start with. Nothing is saved before the person confirms. */
  initialValues?: SharedMemoryInput | null
  sourceChatId?: string
}>(), {
  entry: null,
  initialValues: null,
  sourceChatId: undefined,
})

const open = defineModel<boolean>('open', { default: false })

const headingId = useId()
const titleInputId = useId()
const bodyInputId = useId()
const modal = useTemplateRef<HTMLDialogElement>('modal')
const draftTitle = shallowRef<string>('')
const draftBody = shallowRef<string>('')
const saveError = shallowRef<SharedMemoryError | null>(null)
const { textarea } = useTextareaAutosize({ input: draftBody })
const { isPending, addEntries, updateEntry } = useProjectSharedMemory(
  () => props.projectId,
  { immediate: false },
)

const title = computed<string>(() => {
  return draftTitle.value.replace(/[\r\n]+/g, ' ').trim()
})

const body = computed<string>(() => draftBody.value.trim())

const bodyBytes = computed<number>(() => memoryByteLength(body.value))

const isTitleOverLimit = computed<boolean>(() => {
  return title.value.length > SHARED_MEMORY_LIMITS.maxTitleChars
})

const isBodyOverLimit = computed<boolean>(() => {
  return bodyBytes.value > SHARED_MEMORY_LIMITS.maxBodyBytes
})

const isUnchanged = computed<boolean>(() => {
  return props.entry?.title === title.value && props.entry.body === body.value
})

const isSaveDisabled = computed<boolean>(() => {
  return isPending.value
    || !title.value
    || !body.value
    || isTitleOverLimit.value
    || isBodyOverLimit.value
    || isUnchanged.value
})

const saveText = computed<string>(() => {
  if (isPending.value) {
    return 'Saving...'
  }

  return props.entry ? 'Save changes' : 'Add for everybody'
})

function fillForm() {
  const values = props.entry ?? props.initialValues

  draftTitle.value = values?.title ?? ''
  draftBody.value = values?.body ?? ''
  saveError.value = null
}

function onModalClosed() {
  open.value = false
}

useOpenDialog(open, modal, { onOpen: fillForm })

async function save() {
  if (isSaveDisabled.value) {
    return
  }

  const input = { title: title.value, body: body.value }

  saveError.value = props.entry
    ? await updateEntry(props.entry.id, input)
    : await addEntries([input], props.sourceChatId)

  if (saveError.value) {
    return
  }

  open.value = false
  useSuccessMessage(props.entry
    ? 'Project memory saved'
    : 'Added to project memory')
}
</script>
