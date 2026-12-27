<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-space-modal modal modal-bottom md:modal-middle"
      :aria-labelledby="headingId"
      data-testid="space-modal"
      @close="isOpen = false"
    >
      <div
        class="modal-box flex max-h-[85dvh] flex-col p-0 md:max-w-md max-md:rounded-b-none"
      >
        <div class="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-1">
          <h2
            :id="headingId"
            class="text-base font-bold"
          >
            Spaces
          </h2>
          <button
            type="button"
            class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
            aria-label="Close spaces"
            data-testid="space-modal-close"
            @click="isOpen = false"
          >
            <Icon
              name="lucide:x"
              size="18"
            />
          </button>
        </div>
        <p class="shrink-0 px-4 pb-3 text-sm text-base-content/70">
          Each space has its own chats, projects and files. A chat stays in the
          space where you start it.
        </p>
        <div class="flex min-h-0 flex-col px-4">
          <div class="flex min-h-0 flex-col overflow-hidden rounded-box border border-base-300">
            <ul class="scroll-list min-h-0 flex-1">
              <li
                v-for="space in options"
                :key="space.id ?? 'personal'"
              >
                <button
                  type="button"
                  class="flex w-full cursor-pointer items-center gap-3 rounded-box px-3 py-2 text-left pointer-coarse:min-h-12"
                  :class="space.isCurrent
                    ? 'bg-base-200'
                    : 'hover:bg-base-200'"
                  :aria-current="space.isCurrent ? 'true' : undefined"
                  :disabled="isSwitching"
                  :data-testid="`space-option-${space.id ?? 'personal'}`"
                  @click="choose(space.id)"
                >
                  <SpaceMark
                    :logo-url="space.logoUrl"
                    :is-personal="space.id === null"
                  />
                  <span class="min-w-0 grow">
                    <span class="block wrap-anywhere">{{ space.name }}</span>
                    <span class="block text-xs text-base-content/70">
                      {{ space.hint }}
                    </span>
                  </span>
                  <span
                    v-if="switchingId === space.key"
                    class="loading loading-spinner loading-sm shrink-0"
                    aria-label="Changing the space"
                  />
                  <Icon
                    v-else-if="space.isCurrent"
                    name="lucide:check"
                    size="18"
                    class="shrink-0"
                    aria-label="Current space"
                  />
                </button>
              </li>
            </ul>
          </div>
        </div>
        <div class="shrink-0 px-4 pt-3 pb-[var(--sheet-bottom-padding)] md:pb-4">
          <UiButton
            to="/profile/organizations"
            text="Manage organizations"
            icon-name="lucide:settings"
            :icon-size="16"
            size="sm"
            mode="default"
            outline
            normal-case
            class="hitslop"
            data-testid="space-modal-manage"
            @click="isOpen = false"
          />
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button aria-label="Close spaces">
          close
        </button>
      </form>
    </dialog>
  </Teleport>
</template>
<script setup lang="ts">
interface SpaceOption {
  key: string
  id: string | null
  name: string
  hint: string
  logoUrl: string | null
  isCurrent: boolean
}

const PERSONAL_KEY = 'personal'

const modal = useTemplateRef<HTMLDialogElement>('modal')
const headingId = useId()
const { isOpen } = useSpaceModal()
const { spaces, organization, isSwitching, switchSpace } = useSpace()
const switchingId = shallowRef<string | null>(null)

const options = computed<SpaceOption[]>(() => {
  const currentId = organization.value?.id ?? null

  return [
    {
      key: PERSONAL_KEY,
      id: null,
      name: 'Personal',
      hint: 'Only you, with your own API keys',
      logoUrl: null,
      isCurrent: currentId === null,
    },
    ...spaces.value.map((space) => {
      return {
        key: space.id,
        id: space.id,
        name: space.name,
        hint: 'Your chats, on the organization\'s keys',
        logoUrl: space.logoUrl,
        isCurrent: currentId === space.id,
      }
    }),
  ]
})

useOpenDialog(isOpen, modal)

async function choose(id: string | null) {
  if (id === (organization.value?.id ?? null)) {
    isOpen.value = false

    return
  }

  switchingId.value = id ?? PERSONAL_KEY
  await switchSpace(id)
  switchingId.value = null
}
</script>
