<template>
  <div
    class="w-full"
    @mouseenter="pauseInterval"
    @mouseleave="startInterval"
  >
    <div class="flex items-center justify-between gap-4 p-4">
      <div class="flex min-w-0 items-center gap-4">
        <Icon
          :name="getIcon(message?.type)"
          size="20"
          class="shrink-0"
        />
        <div
          v-if="hasAction"
          class="flex min-w-0 flex-col items-start gap-2 wrap-anywhere"
        >
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="font-bold">{{ messageTitle }}</span>
            <span
              v-if="message.description"
              class="text-xs opacity-80"
            >{{ message.description }}</span>
          </div>
          <UiCopyButton
            v-if="message.copy"
            :value="message.copy.value"
            :text="message.copy.text"
          />
          <UiButton
            v-if="message.link"
            mode="accent"
            size="xs"
            class="hitslop"
            :to="message.link.to"
            :text="message.link.text"
          />
        </div>
        <div
          v-else-if="message.description"
          class="flex min-w-0 flex-col gap-0.5 wrap-anywhere"
        >
          <span class="font-bold">{{ messageTitle }}</span>
          <span class="text-xs opacity-80">{{ message.description }}</span>
        </div>
        <span
          v-else
          class="min-w-0 wrap-anywhere"
        >{{ messageTitle }}</span>
      </div>
      <button
        ref="removeButton"
        type="button"
        class="shrink-0 btn btn-xs btn-circle btn-ghost hitslop"
        @click="removeMessage"
      >
        <Icon name="lucide:x" size="20" />
        <span class="sr-only">Close</span>
      </button>
    </div>
    <progress
      v-show="isAutoRemoved && progress"
      :value="progress"
      max="100"
      class="progress block w-full h-1 bg-black/10"
      :class="{
        'text-error': message.type === 'error',
        'text-success': message.type === 'success',
        'text-info': message.type === 'info',
        'text-warning': message.type === 'warning',
      }"
    />
  </div>
</template>

<script setup lang="ts">
import type {
  MessageWithId,
  MessageType,
} from '~/types/message.d'

const props = defineProps<{
  message: MessageWithId
}>()

const {
  autoRemove,
  autoRemoveTimeout,
} = useAppConfig().messages

const hasAction = computed<boolean>(() => {
  return !!props.message.link || !!props.message.copy
})

const isAutoRemoved = computed<boolean>(() => {
  return autoRemove && !hasAction.value
})

const progress = shallowRef<number>(100)
const interval = ref<NodeJS.Timeout | null>(null)
const removeButton = ref<HTMLButtonElement | null>(null)

const messageTitle = computed(() => {
  return props.message.title || props.message.text || 'Notification'
})

const messages = useMessages()

async function removeMessage() {
  await nextTick()

  interval.value && clearInterval(interval.value)

  const index = messages.value.findIndex((message) => {
    return message.id === props.message.id
  })

  if (index === -1) return

  messages.value.splice(index, 1)
}

async function startInterval() {
  if (!isAutoRemoved.value) return

  interval.value = setInterval(() => {
    progress.value -= 0.25

    if (progress.value <= 0) {
      progress.value = 0
      clearInterval(interval.value!)
      removeMessage()
    }
  }, autoRemoveTimeout / 400)
}

async function pauseInterval() {
  if (!isAutoRemoved.value || !interval.value) return

  clearInterval(interval.value)
  interval.value = null
}

watchPostEffect(() => {
  if (props.message.link) {
    return
  }

  removeButton.value?.focus()
})

onMounted(async () => {
  isAutoRemoved.value && startInterval()
})

onBeforeUnmount(() => {
  isAutoRemoved.value && pauseInterval()
})

function getIcon(type: MessageType | undefined): string {
  if (!type) return 'lucide:circle-dot'

  const icons = {
    error: 'lucide:circle-x',
    success: 'lucide:circle-check-big',
    info: 'lucide:info',
    warning: 'lucide:circle-alert',
  }

  return icons[type]
}
</script>
