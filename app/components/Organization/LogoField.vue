<template>
  <div class="flex flex-wrap items-center gap-4">
    <OrganizationLogo :logo-url="logoUrl" />
    <div class="flex flex-wrap items-center gap-3">
      <UiButton
        :text="logoUrl ? 'Change logo' : 'Add logo'"
        icon-name="lucide:image-up"
        :icon-size="16"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        :disabled="disabled"
        data-testid="organization-logo-change"
        @click="isOpen = true"
      />
      <slot />
    </div>
    <LazyOrganizationLogoModal
      v-if="wasOpened"
      v-model:open="isOpen"
      :upload="upload"
    />
  </div>
</template>
<script setup lang="ts">
import type { ImageUploadInput } from '~/types/image-upload.d'

defineProps<{
  logoUrl: string | null
  disabled: boolean
  upload: (input: ImageUploadInput) => Promise<void>
}>()

const isOpen = shallowRef<boolean>(false)
const wasOpened = shallowRef<boolean>(false)

watch(isOpen, () => {
  wasOpened.value = true
})
</script>
