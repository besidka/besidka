<template>
  <div
    ref="element"
    class="group w-screen sm:w-4xl sm:max-w-chat-column mx-auto transition-opacity"
    :class="{
      'opacity-90 blur-md': anySelected && !isSelected,
      '[@media(pointer:coarse)]:select-none': !isSelected,
    }"
    @contextmenu="onContextMenu"
    @copy="onCopy"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="cancelLongPress"
    @pointercancel="cancelLongPress"
  >
    <div
      class="px-4 sm:px-24"
    >
      <div
        class="relative chat"
        :class="{
          'chat-start': role === 'assistant',
          'chat-end': role === 'user',
        }"
      >
        <div
          class="chat-image avatar rounded-full"
          :class="{
            'avatar-placeholder':
              role === 'assistant' || !resolvedUserImage,
              'max-sm:hidden': hideAssistantAvatarOnMobile
                && role === 'assistant',
          }"
        >
          <div class="bubble w-9 rounded-full bg-base-100 dark:bg-base-content/50 text-text dark:text-base-100 shadow-none">
            <Logo
              v-if="role === 'assistant'"
              short
              class="size-5"
            />
            <template v-else>
              <img
                v-if="resolvedUserImage"
                :alt="resolvedUserName"
                :src="resolvedUserImage"
                @error="hasUserImageFailed = true"
              >
              <Icon v-else name="lucide:user-round" />
            </template>
          </div>
        </div>
        <div class="js-chat-bubble bubble chat-bubble bubble-blocks w-full shadow-none">
          <slot />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'

const props = withDefaults(defineProps<{
  role: UIMessage['role']
  hideAssistantAvatarOnMobile?: boolean
  messageId?: string
  isSelected?: boolean
  anySelected?: boolean
  authorName?: string | null
  authorImage?: string | null
}>(), {
  hideAssistantAvatarOnMobile: true,
  messageId: undefined,
  isSelected: false,
  anySelected: false,
  authorName: undefined,
  authorImage: undefined,
})

const emit = defineEmits<{
  select: [messageId: string, pointer: { x: number, y: number }]
}>()

const { user } = useAuth()
const element = useTemplateRef<HTMLDivElement>('element')

const hasUserImageFailed = shallowRef<boolean>(false)

const sourceUserImage = computed<string | undefined>(() => {
  if (props.authorImage !== undefined) {
    return props.authorImage ?? undefined
  }

  return user.value?.image ?? undefined
})

const resolvedUserImage = computed<string | undefined>(() => {
  return hasUserImageFailed.value ? undefined : sourceUserImage.value
})

watch(sourceUserImage, () => {
  hasUserImageFailed.value = false
})

const resolvedUserName = computed<string | undefined>(() => {
  if (props.authorName !== undefined) {
    return props.authorName ?? undefined
  }

  return user.value?.name ?? undefined
})

function onCopy(event: ClipboardEvent) {
  if (event.defaultPrevented || !event.clipboardData) {
    return
  }

  const selection = window.getSelection()

  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return
  }

  const ranges = Array.from({ length: selection.rangeCount }, (_, index) => {
    return selection.getRangeAt(index)
  })

  const isInsideMessageText = ranges.every((range) => {
    return isRangeInsideSelector(range, '.js-message-text')
  })

  if (!isInsideMessageText) {
    return
  }

  const content = selectionRangesToClipboardContent(ranges)

  if (!content.text.trim()) {
    return
  }

  event.clipboardData.setData('text/html', content.html)
  event.clipboardData.setData('text/plain', content.text)
  event.preventDefault()
}

let longPressTimer: ReturnType<typeof setTimeout> | undefined
let pointerStartX = 0
let pointerStartY = 0

function onContextMenu(event: MouseEvent) {
  if (!props.messageId) return

  if (props.isSelected) return

  if (props.anySelected) {
    event.preventDefault()
    emit('select', props.messageId, {
      x: event.clientX,
      y: event.clientY,
    })

    return
  }

  const target = event.target as HTMLElement

  if (target.closest('a, img')) return

  const selection = window.getSelection()

  if (selection && selection.toString().length > 0) return

  event.preventDefault()
  emit('select', props.messageId, {
    x: event.clientX,
    y: event.clientY,
  })
}

function onPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' || !props.messageId) return
  if (props.isSelected) return

  const messageId = props.messageId

  pointerStartX = event.clientX
  pointerStartY = event.clientY
  longPressTimer = setTimeout(() => {
    emit('select', messageId, { x: pointerStartX, y: pointerStartY })
  }, 500)
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerType === 'mouse') return

  const dx = Math.abs(event.clientX - pointerStartX)
  const dy = Math.abs(event.clientY - pointerStartY)

  if (dx > 8 || dy > 8) {
    cancelLongPress()
  }
}

function cancelLongPress() {
  clearTimeout(longPressTimer)
}

onUnmounted(() => {
  clearTimeout(longPressTimer)
})

defineExpose({
  element,
})
</script>
