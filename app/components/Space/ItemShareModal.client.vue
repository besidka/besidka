<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-space-item-share-modal modal modal-bottom sm:modal-middle"
      :aria-labelledby="headingId"
      data-testid="space-item-share-modal"
      @close="isOpen = false"
    >
      <div class="modal-box max-w-lg max-h-[80vh] flex flex-col">
        <h3
          :id="headingId"
          class="shrink-0 text-lg font-bold"
        >
          Share {{ target?.kind }}
        </h3>
        <p class="shrink-0 text-sm text-base-content/70 wrap-anywhere">
          {{ target?.title }}
        </p>

        <HistoryBoxTabs
          class="mt-4"
          :options="TAB_OPTIONS"
          :model-value="activeTab"
          label="How to share"
          test-id-prefix="space-item-tab"
          @select="onSelectTab"
        />

        <KeepAlive
          v-if="target"
          :key="`${target.kind}:${target.id}:${openCount}`"
        >
          <SpaceItemShare
            v-if="activeTab === 'show'"
            :item="target"
            @close="close"
          />
          <SpaceItemAdd
            v-else
            :item="target"
            @close="close"
          />
        </KeepAlive>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button>close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
type ItemShareTab = 'show' | 'add'

const TAB_OPTIONS: { value: ItemShareTab, label: string }[] = [
  { value: 'show', label: 'Show to people' },
  { value: 'add', label: 'Add to a project' },
]

const headingId = useId()
const modal = useTemplateRef<HTMLDialogElement>('modal')
const { target, isOpen, close } = useSpaceItemShareModal()
const activeTab = shallowRef<ItemShareTab>('show')
const openCount = shallowRef<number>(0)

useOpenDialog(isOpen, modal)

watch(isOpen, (open) => {
  if (open) {
    activeTab.value = 'show'
    openCount.value += 1
  }
})

function onSelectTab(value: string) {
  activeTab.value = value === 'add' ? 'add' : 'show'
}
</script>
