<template>
  <div
    role="alert"
    class="alert alert-warning alert-soft"
    data-testid="organization-two-factor"
  >
    <Icon
      name="lucide:triangle-alert"
      size="16"
      class="shrink-0"
      aria-hidden="true"
    />
    <span>
      Owners and admins need two-factor authentication. Turn it on to
      {{ purpose }}.
    </span>
    <UiButton
      to="/profile/security"
      text="Open security"
      size="sm"
      mode="default"
      outline
      normal-case
      class="hitslop"
    />
  </div>
</template>
<script setup lang="ts">
defineProps<{
  /** Ends the sentence, for example "create an organization". */
  purpose: string
}>()
</script>
