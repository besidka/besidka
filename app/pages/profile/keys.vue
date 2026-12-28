<template>
  <div class="mb-8 text-center">
    <h1 class="text-4xl font-bold">API Keys</h1>
    <h2 class="mt-2">Bringing your API keys to use LLMs from different providers</h2>
  </div>
  <div
    role="alert"
    class="alert alert-soft alert-info mb-8 !shadow-lg"
  >
    <Icon name="lucide:info" size="16" />
    All keys are stored securely and encrypted in database
  </div>
  <ProfileKeysSections :google-tab="isGoogleTabShown">
    <template #google="{ guide }">
      <UiBubble>
        <ProfileGoogleConnection v-if="!isConnectorsActive" />
        <template v-if="googleConnectionData?.byo">
          <div
            v-if="!isConnectorsActive"
            class="divider my-0"
          />
          <ProfileGoogleOwnClient
            :reduced="isConnectorsActive"
            :guide="guide"
          />
        </template>
      </UiBubble>
    </template>
  </ProfileKeysSections>
</template>
<script setup lang="ts">
definePageMeta({
  layout: 'profile',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'API Keys',
  robots: 'noindex, nofollow',
})

const googleDriveFeature = useFeature('google.drive')
const connectorsFeature = useFeature('connectors')
const { data: googleConnectionData } = await useGoogleConnection({
  isPersonal: true,
})

const isConnectorsActive = computed<boolean>(() => {
  return connectorsFeature.value.active
})

const isGoogleTabShown = computed<boolean>(() => {
  return isGoogleTabVisible({
    isConnectorsActive: isConnectorsActive.value,
    isDriveActive: googleDriveFeature.value.active,
    hasConnection: !!googleConnectionData.value?.connection,
    hasByoStatus: !!googleConnectionData.value?.byo,
  })
})
</script>
