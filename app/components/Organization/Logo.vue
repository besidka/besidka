<template>
  <div
    class="avatar shrink-0"
    :class="{ 'avatar-placeholder': !isImageShown }"
  >
    <div
      class="rounded-box bg-base-200"
      :class="SIZE_CLASSES[size]"
    >
      <img
        v-if="isImageShown"
        :src="logoUrl ?? undefined"
        alt=""
        data-testid="organization-logo"
        @error="hasFailed = true"
      >
      <Icon
        v-else
        name="lucide:building-2"
        :size="size === 'sm' ? 20 : 28"
        aria-hidden="true"
      />
    </div>
  </div>
</template>
<script setup lang="ts">
const props = withDefaults(defineProps<{
  logoUrl: string | null
  size?: 'sm' | 'md'
}>(), {
  size: 'md',
})

const SIZE_CLASSES = { sm: 'w-10', md: 'w-14' }

const hasFailed = shallowRef<boolean>(false)

const isImageShown = computed<boolean>(() => {
  return !!props.logoUrl && !hasFailed.value
})

watch(() => props.logoUrl, () => {
  hasFailed.value = false
})
</script>
