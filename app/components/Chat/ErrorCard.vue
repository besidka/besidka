<template>
  <div
    v-if="error"
    class="alert alert-error alert-soft flex flex-col items-start gap-0"
    data-testid="chat-error-card"
  >
    <p
      v-for="(line, lineIndex) in buildChatErrorLines(error)"
      :key="`chat-error-card-line-${lineIndex}`"
      class="wrap-anywhere"
    >
      {{ line }}
    </p>
    <button
      v-if="action"
      type="button"
      class="btn btn-sm hitslop mt-3"
      data-testid="chat-error-action"
      @click="runAction"
    >
      {{ action.label }}
    </button>
  </div>
</template>

<script setup lang="ts">
import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import { buildChatErrorLines } from '~/composables/chat'
import {
  buildChatErrorEventTarget,
  markChatErrorShown,
  resolveChatErrorAction,
} from '~/utils/chat-error-action'
import type { ChatErrorAction } from '~/utils/chat-error-action'
import { getModel } from '#shared/utils/model'

const props = defineProps<{
  error: ChatErrorPayload | null
  actionable?: boolean
}>()

const CHAT_EVENT_PATH = '/chats'

const nuxtApp = useNuxtApp()
const { defaultChatModelId } = useDefaultModels()
const { userModel } = useUserModel()
const { track } = useLandingAnalytics()
const { getKeysPath } = useKeyAccess()

const action = computed<ChatErrorAction | null>(() => {
  if (!props.actionable || !props.error) {
    return null
  }

  const fallbackModelId = defaultChatModelId.value

  return resolveChatErrorAction(props.error, {
    currentModelId: userModel.value,
    fallbackModelId,
    fallbackModelName: getModel(fallbackModelId).modelName,
    getOrganizationKeysPath: provider => getKeysPath({ provider }),
  })
})

async function runAction() {
  const currentAction = action.value

  if (!currentAction || !props.error) {
    return
  }

  track('chat_error_action', {
    target: buildChatErrorEventTarget(props.error, currentAction),
  }, { path: CHAT_EVENT_PATH })

  if (currentAction.href) {
    await navigateTo(currentAction.href)

    return
  }

  if (currentAction.kind === 'switch-model' && currentAction.modelId) {
    userModel.value = currentAction.modelId

    return
  }

  await nuxtApp.callHook('chat-input:open-model-picker')
}

onMounted(() => {
  if (!props.actionable || !props.error) {
    return
  }

  const target = buildChatErrorEventTarget(props.error)
  const dedupeKey = props.error.requestId ?? target

  if (!markChatErrorShown(dedupeKey)) {
    return
  }

  track('chat_error_shown', { target }, { path: CHAT_EVENT_PATH })
})
</script>
