<template>
  <p
    class="px-3 text-xs text-center opacity-80"
    data-testid="oauth-age-notice"
  >
    By continuing with {{ method }}, you confirm you are 18 or over and accept
    the
    <NuxtLink
      to="/terms-of-use"
      class="underline hover:no-underline"
    >Terms of Use</NuxtLink>
    and
    <NuxtLink
      to="/privacy-policy"
      class="underline hover:no-underline"
    >Privacy Policy</NuxtLink>.
  </p>
</template>
<script setup lang="ts">
withDefaults(defineProps<{
  method?: string
}>(), {
  method: 'Google or GitHub',
})
</script>
