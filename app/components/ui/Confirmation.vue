<template>
  <dialog
    ref="modal"
    class="modal modal-bottom sm:modal-middle"
    @cancel.prevent="decline"
  >
    <div class="modal-box">
      <h3
        v-if="confirmation"
        class="text-center text-lg font-bold"
      >
        {{ confirmation.text }}
      </h3>
      <p
        v-if="confirmation?.subtitle"
        class="pt-4 text-sm text-base-content/70"
      >
        {{ confirmation.subtitle }}
      </p>
      <div
        v-else-if="confirmation?.alert"
        role="alert"
        class="alert alert-error alert-soft my-4 justify-center text-sm"
      >
        Be careful, this action cannot be undone.
      </div>
      <p
        v-if="confirmation?.note"
        data-testid="confirmation-note"
        class="pt-4 text-sm text-base-content/70"
      >
        {{ confirmation.note.text }}
        <NuxtLink
          :to="confirmation.note.to"
          target="_blank"
          class="link"
        >{{ confirmation.note.linkText }}</NuxtLink>.
      </p>
      <div class="modal-action">
        <button
          type="button"
          data-testid="confirmation-decline"
          class="btn btn-ghost btn-sm hitslop"
          :class="{ 'pointer-coarse:min-h-12': actions.length > 1 }"
          @click="decline"
        >
          {{ confirmation ? labelDecline : 'Close' }}
        </button>
        <button
          v-if="confirmation && actions.length === 1"
          type="button"
          data-testid="confirmation-action-0"
          class="btn btn-sm hitslop"
          :class="{
            'btn-primary': !confirmation?.alert,
            'btn-error': confirmation?.alert
          }"
          @click="confirmAt(0)"
        >
          {{ actions[0] }}
        </button>
        <div
          v-else-if="confirmation && actions.length > 1"
          data-testid="confirmation-actions-split"
          class="join"
        >
          <button
            type="button"
            data-testid="confirmation-action-0"
            class="btn light:btn-primary dark:btn-secondary btn-sm join-item rounded-l-full rounded-r-none pointer-coarse:min-h-12"
            @click="confirmAt(0)"
          >
            {{ actions[0] }}
          </button>
          <details
            ref="moreActions"
            class="dropdown dropdown-top dropdown-end join-item border-0 rounded-l-none rounded-r-full"
          >
            <summary
              class="btn light:btn-primary dark:btn-secondary btn-sm join-item px-2 rounded-l-none rounded-r-full pointer-coarse:min-h-12 pointer-coarse:min-w-12"
              aria-label="More actions"
            >
              <Icon name="lucide:chevron-up" size="14" />
            </summary>
            <div class="dropdown-content z-50 w-40 pb-2">
              <div class="bg-base-100 rounded-box w-full shadow-sm">
                <ul class="menu menu-sm menu-touch w-full">
                  <li
                    v-for="(action, index) in actions.slice(1)"
                    :key="index"
                  >
                    <button
                      type="button"
                      :data-testid="`confirmation-action-${index + 1}`"
                      class="w-full"
                      @click="confirmAt(index + 1)"
                    >
                      {{ action }}
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
    <button
      type="button"
      class="modal-backdrop"
      aria-label="Close"
      @click="decline"
    />
  </dialog>
</template>

<script setup lang="ts">
interface Props {
  labelDecline?: string
}

const props = withDefaults(defineProps<Props>(), {
  labelDecline: 'Decline',
})

const confirmation = useConfirmation()

const actions = computed(() => confirmation.value?.actions ?? [])

const labelDecline = computed<string>(() => {
  return confirmation.value?.labelDecline ?? props.labelDecline
})

const modal = useTemplateRef<HTMLDialogElement>('modal')
const moreActions = useTemplateRef<HTMLDetailsElement>('moreActions')

useDropdownKeyboard(moreActions)

watch(confirmation, () => {
  if (!modal.value) return

  confirmation.value
    ? modal.value.showModal()
    : modal.value.close()
})

function confirmAt(index: number) {
  const label = actions.value[index]!

  resolveConfirmation({ label, index })
}

function decline() {
  resolveConfirmation(null)
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.overlay-enter-active,
.overlay-leave-active,
.confirm-enter-active,
.confirm-leave-active {
    @apply transition-all duration-500;
}

.overlay-enter-from,
.overlay-leave-to {
    @apply opacity-0 invisible;
}

.confirm-enter-from,
.confirm-leave-to {
    @apply opacity-0 invisible -translate-y-8;
}
</style>
