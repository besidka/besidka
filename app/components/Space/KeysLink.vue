<template>
  <NuxtLink
    v-if="path"
    :to="path"
    class="link"
  >{{ linkText }}</NuxtLink>
  <span v-else>the organization's Keys page (its owners and admins can)</span>
</template>
<script setup lang="ts">
const props = defineProps<{
  /** Opens the card of this provider or gateway. */
  provider?: string | null
}>()

const { getKeyAdder, getKeysPath } = useKeyAccess()

const path = computed<string | null>(() => {
  return getKeysPath({ provider: props.provider })
})

const linkText = computed<string>(() => {
  return getKeyAdder(props.provider) === 'organization'
    ? 'the organization\'s Keys page'
    : 'your API Keys page'
})
</script>
