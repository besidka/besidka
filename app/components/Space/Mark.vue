<template>
  <img
    v-if="logoUrl && !hasFailed"
    :src="logoUrl"
    alt=""
    class="size-5 shrink-0 rounded-sm object-cover"
    @error="hasFailed = true"
  >
  <Icon
    v-else
    :name="isPersonal ? 'lucide:user-round' : 'lucide:building-2'"
    size="20"
    class="shrink-0"
    aria-hidden="true"
  />
</template>
<script setup lang="ts">
const props = defineProps<{
  logoUrl: string | null
  isPersonal: boolean
}>()

const hasFailed = shallowRef<boolean>(false)

watch(() => props.logoUrl, () => {
  hasFailed.value = false
})
</script>
