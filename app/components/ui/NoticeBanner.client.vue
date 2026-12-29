<template>
  <div
    ref="rootRef"
    class="relative shrink-0 px-3 pb-1 sm:px-4"
    :class="isChatPage ? 'pt-[calc(var(--sat)_+_0.5rem)]' : 'pt-2'"
  >
    <div
      role="status"
      class="alert alert-info alert-soft mx-auto max-w-4xl gap-2 py-2 text-xs sm:text-sm"
    >
      <Icon
        :name="iconName"
        size="18"
        class="shrink-0"
      />
      <span class="min-w-0 flex-1">
        <slot />
      </span>
      <UiButton
        circle
        ghost
        size="xs"
        text="Dismiss notice"
        tooltip-position="left"
        icon-only
        icon-name="lucide:x"
        aria-label="Dismiss notice"
        class="hitslop"
        data-testid="notice-banner-dismiss"
        @click="emit('dismiss')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  iconName?: string
}>(), {
  iconName: 'lucide:info',
})

const emit = defineEmits<{
  dismiss: []
}>()

const isVisibleState = useNoticeBannerVisibility()
const heightState = useNoticeBannerHeight()
const route = useRoute()
const rootRef = useTemplateRef<HTMLDivElement>('rootRef')
const { height } = useElementSize(rootRef, undefined, {
  box: 'border-box',
})

const isChatPage = computed<boolean>(() => {
  return route.name === 'chats-slug'
})

isVisibleState.value = true

watchEffect(() => {
  heightState.value = Math.ceil(height.value)
})

onBeforeUnmount(() => {
  isVisibleState.value = false
  heightState.value = 0
})
</script>
