<template>
  <AuthLastUsedContainer>
    <Transition name="slide-fade">
      <LazyAuthLastUsedBadge v-if="isLastUsed" />
    </Transition>
    <UiButton
      :text="text"
      block
      :to="link"
      :mode="isLastUsed ? 'accent' : 'primary'"
      icon-name="lucide:building-2"
      :disabled="disabled"
      data-testid="company-sign-in-link"
    />
  </AuthLastUsedContainer>
</template>
<script setup lang="ts">
defineProps<{
  text: string
  disabled: boolean
}>()

const { lastLoginMethod } = useAuth()
const route = useRoute()

const isLastUsed = computed<boolean>(() => {
  return lastLoginMethod.value === COMPANY_SIGN_IN_METHOD
})
const link = computed<string>(() => {
  return appendSignedOAuthQueryToPath(
    appendNextToPath(
      COMPANY_SIGN_IN_PATH,
      resolveSafeNextPath(route.query.next),
    ),
    pickSignedOAuthQuery(route.query),
  )
})
</script>
<style scoped>
  .slide-fade-enter-active {
    transition: all 0.3s ease-out;
  }

  .slide-fade-leave-active {
    transition: all 0.8s cubic-bezier(1, 0.5, 0.8, 1);
  }

  .slide-fade-enter-from,
  .slide-fade-leave-to {
    transform: translateY(5px);
    opacity: 0;
  }
</style>
