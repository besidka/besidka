<template>
  <dialog
    ref="dialog"
    class="modal modal-bottom sm:modal-middle"
    aria-labelledby="admin-step-up-title"
    aria-describedby="admin-step-up-description"
    data-testid="admin-step-up-modal"
    @cancel.prevent="cancel"
    @close="resolveAdminStepUp(false)"
  >
    <form
      class="modal-box grid gap-4"
      @submit.prevent="verify"
    >
      <h2
        id="admin-step-up-title"
        class="text-center text-lg font-bold"
      >
        Confirm it's you
      </h2>
      <p
        id="admin-step-up-description"
        class="text-center text-sm text-base-content/70"
        data-testid="admin-step-up-description"
      >
        {{ description }}
      </p>
      <UiFormOtp
        v-if="!isExhausted"
        ref="codeField"
        v-model="code"
        :disabled="isVerifying"
        data-testid="admin-step-up-code"
        @complete="verify"
      />
      <div class="modal-action mt-0">
        <button
          type="button"
          class="btn btn-ghost btn-sm hitslop"
          :disabled="isVerifying"
          data-testid="admin-step-up-cancel"
          @click="cancel"
        >
          Cancel
        </button>
        <button
          v-if="isExhausted"
          type="button"
          class="btn btn-primary btn-sm hitslop"
          :disabled="isVerifying"
          data-testid="admin-step-up-sign-in-again"
          @click="signInAgain"
        >
          Sign in again
        </button>
        <button
          v-else
          type="submit"
          class="btn btn-primary btn-sm hitslop"
          :disabled="!canVerify"
          data-testid="admin-step-up-verify"
        >
          {{ isVerifying ? 'Verifying...' : 'Verify' }}
        </button>
      </div>
    </form>
    <button
      type="button"
      class="modal-backdrop"
      aria-label="Close"
      :disabled="isVerifying"
      @click="cancel"
    />
  </dialog>
</template>

<script setup lang="ts">
import UiFormOtp from '~/components/ui/Form/Otp.vue'
import {
  ADMIN_STEP_UP_ATTEMPTS_EXHAUSTED,
  ADMIN_STEP_UP_WINDOW_MINUTES,
} from '#shared/utils/admin-step-up'

const CODE_LENGTH = 6
const WRONG_CODE = 'INVALID_CODE'

const $auth = useAuth()
const route = useRoute()

const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const codeField = useTemplateRef<InstanceType<typeof UiFormOtp>>('codeField')
const code = shallowRef<string>('')
const isVerifying = shallowRef<boolean>(false)
const isExhausted = shallowRef<boolean>(false)

const canVerify = computed<boolean>(() => {
  return code.value.length === CODE_LENGTH && !isVerifying.value
})

const description = computed<string>(() => {
  return isExhausted.value
    ? 'There were too many wrong codes in this session. Sign in again to '
    + 'get new attempts.'
    : 'Enter the 6-digit code from your authenticator app. You won\'t be '
      + `asked again for ${ADMIN_STEP_UP_WINDOW_MINUTES} minutes.`
})

onMounted(async () => {
  dialog.value?.showModal()
  await nextTick()
  codeField.value?.focus()
})

function cancel() {
  if (isVerifying.value) {
    return
  }

  resolveAdminStepUp(false)
}

async function showVerifyError(error: { code?: string, message?: string }) {
  if (error.code === ADMIN_STEP_UP_ATTEMPTS_EXHAUSTED) {
    isExhausted.value = true

    return
  }

  if (error.code === WRONG_CODE) {
    useErrorMessage(
      'Wrong code',
      'Check your authenticator app and try again.',
    )
  } else {
    useErrorMessage(error.message || 'Failed to verify the code')
  }

  await nextTick()
  codeField.value?.focus()
}

async function verify() {
  if (!canVerify.value) {
    return
  }

  isVerifying.value = true

  try {
    const { error } = await $auth.client.twoFactor.verifyTotp({
      code: code.value,
    })

    code.value = ''
    isVerifying.value = false

    if (error) {
      await showVerifyError(error)

      return
    }

    resolveAdminStepUp(true)
  } catch {
    isVerifying.value = false
    useErrorMessage('Failed to verify the code', 'Check your connection.')
  }
}

async function signInAgain() {
  isVerifying.value = true

  await $auth.signOut({
    redirectTo: appendSignedOAuthQueryToPath(
      '/signin',
      pickSignedOAuthQuery(route.query),
    ),
  })
}
</script>
