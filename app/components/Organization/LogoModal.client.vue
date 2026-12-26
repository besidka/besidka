<template>
  <UiImageUploadModal
    v-model:open="isOpen"
    test-id="organization-logo"
    noun="logo"
    heading="Organization logo"
    crop-heading="Crop the logo"
    note="You can crop and zoom the logo before it is saved."
    shape="square"
    :max-side="LOGO_SIDE"
    :max-upload-bytes="ORGANIZATION_LOGO_MAX_BYTES"
    :upload="upload"
  />
</template>
<script setup lang="ts">
import type { ImageUploadInput } from '~/types/image-upload.d'
import { ORGANIZATION_LOGO_MAX_BYTES } from '#shared/utils/organizations'

const LOGO_SIDE = 512

defineProps<{
  upload: (input: ImageUploadInput) => Promise<void>
}>()

const isOpen = defineModel<boolean>('open', { required: true })
</script>
