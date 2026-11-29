<template>
  <div
    class="grid min-w-0 gap-2 rounded-box border border-base-content/10 p-3
      text-sm"
    data-testid="google-redirect-note"
  >
    <p data-testid="google-redirect-note-text">
      Google must know this address. If Google shows
      <code>redirect_uri_mismatch</code>, add it to your own Google client's
      Authorized redirect URIs.
    </p>
    <div class="relative z-10 flex items-center gap-2">
      <code
        class="min-w-0 flex-1 break-all rounded-box bg-base-200 px-3 py-2
          text-xs"
        data-testid="google-redirect-note-uri"
      >{{ redirectUri }}</code>
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-circle shrink-0"
        aria-label="Copy the redirect URI"
        data-testid="google-redirect-note-copy"
        @click="copy"
      >
        <Icon
          name="lucide:copy"
          size="16"
        />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  redirectUri: string
}>()

async function copy() {
  try {
    await navigator.clipboard.writeText(props.redirectUri)
    useSuccessMessage('Redirect URI copied')
  } catch (exception) {
    useErrorMessage(
      'The redirect URI could not be copied',
      exception instanceof Error ? exception.message : undefined,
    )
  }
}
</script>
