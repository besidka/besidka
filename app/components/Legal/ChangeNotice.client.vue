<template>
  <UiNoticeBanner
    v-if="notice"
    data-testid="legal-change-notice"
    @dismiss="dismiss"
  >
    Changes to the {{ documentsLabel }} take effect on
    {{ effectiveDateLabel }}.
    <NuxtLink
      :to="href"
      class="link hitslop whitespace-nowrap before:min-w-0"
      data-testid="legal-change-notice-link"
    >
      See what changes
    </NuxtLink>
  </UiNoticeBanner>
</template>

<script setup lang="ts">
const { notice, documentsLabel, effectiveDateLabel, href, dismiss }
  = useLegalNoticeBanner()
</script>
