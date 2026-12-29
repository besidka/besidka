<template>
  <UiNoticeBanner
    v-if="banner"
    icon-name="lucide:banknote-x"
    data-testid="free-models-banner"
    @dismiss="dismiss"
  >
    {{ text }}
    <button
      v-if="tryLabel"
      type="button"
      class="link hitslop whitespace-nowrap before:min-w-0"
      data-testid="free-models-banner-try"
      @click="tryModel"
    >
      {{ tryLabel }}
    </button>
  </UiNoticeBanner>
</template>

<script setup lang="ts">
const { banner, text, tryLabel, tryModel, dismiss } = useFreeModelsBanner()
</script>
