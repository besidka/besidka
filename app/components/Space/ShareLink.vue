<template>
  <div class="pt-2 space-y-2">
    <label class="label" :for="linkId">
      <span class="label-text">Link for these people</span>
    </label>
    <div class="join w-full">
      <input
        :id="linkId"
        type="text"
        readonly
        class="input input-bordered join-item flex-1"
        :value="shareUrl"
        data-testid="space-share-link"
      >
      <button
        type="button"
        class="btn join-item gap-1.5"
        data-testid="space-share-copy-link"
        @click="onCopyLink"
      >
        <Icon
          :name="isCopied ? 'lucide:check' : 'lucide:copy'"
          size="14"
        />
        <span>{{ isCopied ? 'Copied!' : 'Copy' }}</span>
      </button>
    </div>
    <a
      :href="sharePath"
      target="_blank"
      rel="noopener noreferrer"
      class="link text-sm"
    >
      Open shared page
    </a>
  </div>
</template>

<script setup lang="ts">
/** The address of a share inside an organization. */
const props = defineProps<{
  slug: string
}>()

const linkId = useId()
const isCopied = refAutoReset<boolean>(false, 2000)

const sharePath = computed<string>(() => getSpaceSharePath(props.slug))

const shareUrl = computed<string>(() => {
  return import.meta.client
    ? `${window.location.origin}${sharePath.value}`
    : sharePath.value
})

async function onCopyLink() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    isCopied.value = true
  } catch {
    useErrorMessage('Failed to copy link')
  }
}
</script>
