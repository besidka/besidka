<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="modal modal-bottom sm:modal-middle"
      :aria-labelledby="titleId"
      :aria-describedby="descriptionId"
      data-testid="legal-artifact-storage-consent-modal"
      @cancel.prevent="decline"
    >
      <form
        class="modal-box grid gap-4"
        @submit.prevent="accept"
      >
        <h2
          :id="titleId"
          class="text-lg font-bold"
        >
          {{ text.label }}
        </h2>
        <div
          :id="descriptionId"
          class="grid gap-3 text-sm"
        >
          <p>{{ text.explanation }}</p>
          <p>
            <NuxtLink
              to="/privacy-policy#sensitive-information-in-your-chats"
              target="_blank"
              class="link"
            >
              Sensitive information in the Privacy Policy
            </NuxtLink>
          </p>
        </div>
        <label class="flex cursor-pointer items-start gap-3 text-sm">
          <input
            v-model="isConsentGiven"
            type="checkbox"
            class="checkbox checkbox-sm mt-0.5"
            data-testid="legal-artifact-storage-consent-checkbox"
          >
          <span>
            <strong>{{ ARTIFACT_CONSENT_LEAD }}</strong> {{ text.statement }}
          </span>
        </label>
        <p class="text-sm text-base-content/70">
          If you cancel, your artifacts still work, but what you enter is gone
          when you close them. You can withdraw your consent at any time in
          Profile → Security → Privacy & consent.
        </p>
        <div class="modal-action mt-0">
          <button
            type="button"
            class="btn btn-ghost btn-sm hitslop min-w-28"
            :disabled="isSaving"
            data-testid="legal-artifact-storage-consent-cancel"
            @click="decline"
          >
            Cancel
          </button>
          <button
            type="submit"
            class="btn btn-primary btn-sm hitslop min-w-28"
            :disabled="!canContinue"
            data-testid="legal-artifact-storage-consent-continue"
          >
            Save progress
          </button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import {
  ARTIFACT_CONSENT_LEAD,
  artifactConsentTexts,
} from '#shared/utils/artifact-consent'

const emit = defineEmits<{
  close: [isGranted: boolean]
}>()

const { isSaving, giveArtifactConsent } = useLegalConsent()

const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const titleId = useId()
const descriptionId = useId()
const isConsentGiven = shallowRef<boolean>(false)
const text = artifactConsentTexts.storage

const canContinue = computed<boolean>(() => {
  return isConsentGiven.value && !isSaving.value
})

onMounted(() => {
  dialog.value?.showModal()
})

function close(isGranted: boolean) {
  dialog.value?.close()
  emit('close', isGranted)
}

async function accept() {
  if (!canContinue.value || !await giveArtifactConsent('storage')) {
    return
  }

  close(true)
}

function decline() {
  if (isSaving.value) {
    return
  }

  close(false)
}
</script>
