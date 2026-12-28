<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      data-testid="chat-share-modal"
      class="js-chat-share-modal modal modal-bottom sm:modal-middle"
      @close="onModalClosed"
    >
      <div class="modal-box max-w-lg max-h-[80vh] flex flex-col">
        <h3 class="shrink-0 text-lg font-bold">
          Share chat
        </h3>

        <HistoryBoxTabs
          v-if="organization"
          class="mt-4"
          :options="tabOptions"
          :model-value="activeTab"
          label="How to share"
          test-id-prefix="share-tab"
          @select="onSelectTab"
        />

        <ChatSpaceShare
          v-if="isInsideTab && targetChatSlug"
          :key="targetChatSlug"
          :chat-slug="targetChatSlug"
          @close="close"
        />

        <div
          v-if="!isInsideTab"
          class="flex-1 min-h-0 overflow-y-auto mt-2.5 py-1.5 -mx-1.5 px-1.5 space-y-4"
        >
          <template v-if="isLoading">
            <div
              data-testid="share-form-skeleton"
              class="space-y-4"
            >
              <div class="skeleton skeleton--default h-9 w-full rounded-lg" />
              <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
              <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
              <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
              <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
              <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
            </div>
          </template>
          <template v-else>
            <div>
              <label class="label mb-1.5" for="chat-share-duration">
                <span class="label-text">Link expires</span>
              </label>
              <select
                id="chat-share-duration"
                v-model="duration"
                data-testid="share-duration-select"
                class="select select-bordered select-sm w-full"
              >
                <option value="hour">1 hour</option>
                <option value="day">1 day</option>
                <option value="week">1 week</option>
                <option value="month">1 month</option>
                <option value="year">1 year</option>
                <option value="never">Never</option>
              </select>
            </div>

            <div class="form-control">
              <label
                class="label cursor-pointer w-full flex items-center
                  justify-between gap-3"
              >
                <span class="label-text flex-1 min-w-0 text-start">
                  Allow search engines to index this page
                </span>
                <input
                  v-model="indexable"
                  type="checkbox"
                  data-testid="share-toggle-indexable"
                  class="toggle toggle-sm shrink-0"
                  :disabled="targetHoldsGoogleData"
                >
              </label>
            </div>

            <div class="form-control">
              <label
                class="label cursor-pointer w-full flex items-center
                  justify-between gap-3"
              >
                <span class="label-text flex-1 min-w-0 text-start">
                  Show images & file names
                </span>
                <input
                  v-model="showFiles"
                  type="checkbox"
                  data-testid="share-toggle-files"
                  class="toggle toggle-sm shrink-0"
                >
              </label>
            </div>

            <div class="form-control">
              <label
                class="label cursor-pointer w-full flex items-center
                  justify-between gap-3"
              >
                <span class="label-text flex-1 min-w-0 text-start">
                  Show message details
                </span>
                <input
                  v-model="showMetadata"
                  type="checkbox"
                  data-testid="share-toggle-metadata"
                  class="toggle toggle-sm shrink-0"
                >
              </label>
            </div>

            <div class="form-control">
              <label
                class="label cursor-pointer w-full flex items-center
                  justify-between gap-3"
              >
                <span class="label-text flex-1 min-w-0 text-start">
                  Show your name and picture
                </span>
                <input
                  v-model="showAuthorAvatar"
                  type="checkbox"
                  data-testid="share-toggle-author"
                  class="toggle toggle-sm shrink-0"
                >
              </label>
            </div>

            <div class="form-control">
              <label
                class="label cursor-pointer w-full flex items-center
                  justify-between gap-3"
              >
                <span class="label-text flex-1 min-w-0 text-start">
                  Allow branching
                </span>
                <input
                  v-model="allowBranch"
                  type="checkbox"
                  data-testid="share-toggle-branch"
                  class="toggle toggle-sm shrink-0"
                >
              </label>
            </div>

            <div
              v-if="targetHasFiles && showFiles"
              data-testid="share-files-warning"
              role="alert"
              class="alert alert-warning alert-soft text-sm"
            >
              <Icon name="lucide:triangle-alert" size="16" />
              <span>
                Images and file names in this chat will be visible to
                anyone with the link.
              </span>
            </div>

            <div
              data-testid="share-memory-warning"
              role="note"
              class="alert alert-info alert-soft text-sm"
            >
              <Icon name="lucide:book-user" size="16" />
              <span>
                Replies may restate your saved profile and preferences from
                memory. Anyone with the link can read them.
              </span>
            </div>

            <div
              v-if="targetUsedConnector"
              data-testid="share-connector-warning"
              role="note"
              class="alert alert-warning alert-soft text-sm"
            >
              <Icon name="lucide:cable" size="16" />
              <span>
                Replies may repeat data from a connected service, such as
                your issues or documents. Anyone with the link can read it.
              </span>
            </div>

            <div
              v-if="targetHoldsGoogleData"
              data-testid="share-google-data"
              role="note"
              class="alert alert-warning alert-soft text-sm"
            >
              <Icon name="lucide:shield-alert" size="16" />
              <div class="grid gap-2">
                <span>
                  This chat holds content from Google Drive, Calendar or
                  Gmail. Replies that repeat it would be visible to anyone
                  with the link. Search engines never index it. Google files
                  themselves are never shared.
                </span>
                <ul
                  v-if="targetGoogleItems.length > 0"
                  data-testid="share-google-data-items"
                  class="list-disc ps-5 break-all"
                >
                  <li
                    v-for="item in targetGoogleItems"
                    :key="item"
                  >
                    {{ item }}
                  </li>
                </ul>
                <span
                  v-if="share?.googleOptInNeeded"
                  data-testid="share-google-data-paused"
                >
                  The link is paused because new Google content was added
                  after you shared it. Share again to turn it back on.
                </span>
                <label class="flex items-center gap-2 cursor-pointer">
                  <input
                    v-model="includeGoogleContent"
                    type="checkbox"
                    data-testid="share-google-data-opt-in"
                    class="checkbox checkbox-sm"
                  >
                  <span>Share the Google content in this chat</span>
                </label>
              </div>
            </div>

            <div
              data-testid="share-pii-slot"
              class="min-h-36 sm:min-h-28"
            >
              <div
                v-if="piiView === 'skeleton'"
                data-testid="share-pii-skeleton"
                class="skeleton skeleton--default h-36 sm:h-28 w-full
                  rounded-box"
              />
              <div
                v-else-if="piiView === 'warning'"
                data-testid="share-pii-warning"
                role="alert"
                class="alert alert-warning alert-soft min-h-36 sm:min-h-28
                  text-sm"
              >
                <Icon name="lucide:triangle-alert" size="16" />
                <span>
                  This chat may contain personal data{{ piiKindsLabel }}.
                  Anyone with the link can read it. Your own contact details
                  count too.
                  <strong
                    v-if="indexable"
                    data-testid="share-pii-indexable"
                  >
                    It can also appear in search engines.
                  </strong>
                </span>
              </div>
              <div
                v-else-if="piiView === 'clear'"
                data-testid="share-pii-clear"
                role="note"
                class="alert alert-success alert-soft min-h-36 sm:min-h-28
                  text-sm"
              >
                <Icon name="lucide:shield-check" size="16" />
                <span>
                  No personal data found. The check can miss things, so
                  read the chat once more before you share it.
                </span>
              </div>
              <div
                v-else
                data-testid="share-pii-reminder"
                role="note"
                class="alert alert-info alert-soft min-h-36 sm:min-h-28
                  text-sm"
              >
                <Icon name="lucide:info" size="16" />
                <span>
                  {{ SHARE_PII_GENERIC_REMINDER }}
                  <strong
                    v-if="indexable"
                    data-testid="share-pii-indexable"
                  >
                    With search indexing on, it can appear in search engines.
                  </strong>
                </span>
              </div>
            </div>

            <div
              v-if="share"
              class="pt-2 space-y-2"
            >
              <label class="label" for="chat-share-link">
                <span class="label-text">Share link</span>
              </label>
              <div class="join w-full">
                <input
                  id="chat-share-link"
                  data-testid="share-link-input"
                  type="text"
                  readonly
                  class="input input-bordered join-item flex-1"
                  :value="share.url ?? ''"
                >
                <button
                  type="button"
                  data-testid="share-copy-button"
                  class="btn join-item gap-1.5"
                  @click="onCopyLink"
                >
                  <Icon
                    :name="justCopied ? 'lucide:check' : 'lucide:copy'"
                    size="14"
                    class="transition-transform duration-200"
                  />
                  <span class="transition-opacity duration-200">
                    {{ justCopied ? 'Copied!' : 'Copy' }}
                  </span>
                </button>
              </div>
              <a
                v-if="share.url"
                :href="share.url"
                target="_blank"
                rel="noopener noreferrer"
                class="link link-primary text-sm"
              >
                Open shared page
              </a>
            </div>
          </template>
        </div>

        <div
          v-if="!isInsideTab"
          class="shrink-0 modal-action"
        >
          <button
            v-if="share"
            type="button"
            data-testid="share-revoke-button"
            class="btn btn-error btn-soft btn-sm hitslop"
            :disabled="isSaving || isLoading"
            @click="onRevoke"
          >
            Stop sharing
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm hitslop"
            @click="close"
          >
            Close
          </button>
          <button
            type="button"
            data-testid="share-generate-button"
            class="btn btn-primary btn-sm hitslop"
            :disabled="isSaving || isLoading || isGoogleOptInMissing"
            @click="onGenerate"
          >
            {{ share ? 'Update' : 'Generate link' }}
          </button>
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button>Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { ChatShareDuration } from '~/types/chat-share.d'
import { JEV_SHARE_CHECK_DEBOUNCE_MS } from '#shared/utils/jev-policy'
import {
  SHARE_PII_GENERIC_REMINDER,
  describeSharePiiKinds,
} from '#shared/utils/share-pii'

const {
  isModalOpen,
  targetChatSlug,
  targetHasFiles,
  targetUsedConnector,
  targetHoldsGoogleData,
  targetGoogleItems,
  share,
  shareCheck,
  isLoading,
  isSaving,
  closeShareModal,
  createOrUpdateShare,
  runShareCheck,
  revokeShare,
} = useChatShare()

type ShareTab = 'inside' | 'public'

const modal = useTemplateRef<HTMLDialogElement>('modal')
const { organization } = useSpace()

/** Colleagues come first in an organization, a public link is one press off. */
const activeTab = shallowRef<ShareTab>('inside')

const isInsideTab = computed<boolean>(() => {
  return organization.value !== null && activeTab.value === 'inside'
})

const tabOptions = computed(() => [
  { value: 'inside', label: `Inside ${organization.value?.name}` },
  { value: 'public', label: 'Public link' },
])

function onSelectTab(value: string) {
  activeTab.value = value === 'public' ? 'public' : 'inside'
}

const duration = shallowRef<ChatShareDuration>('never')
const indexable = shallowRef<boolean>(false)
const showFiles = shallowRef<boolean>(false)
const showMetadata = shallowRef<boolean>(false)
const showAuthorAvatar = shallowRef<boolean>(false)
const allowBranch = shallowRef<boolean>(false)
const includeGoogleContent = shallowRef<boolean>(false)
const justCopied = shallowRef<boolean>(false)

const isGoogleOptInMissing = computed<boolean>(() => {
  return targetHoldsGoogleData.value && !includeGoogleContent.value
})

let copiedTimeoutId: ReturnType<typeof setTimeout> | null = null

const piiWarnings = computed(() => {
  return shareCheck.value.result?.warnings ?? []
})

const piiKindsLabel = computed<string>(() => {
  const { labels, hasMore } = describeSharePiiKinds(piiWarnings.value)

  if (labels.length === 0) {
    return ''
  }

  return ` (${labels.join(', ')}${hasMore ? '…' : ''})`
})

type PiiView = 'skeleton' | 'warning' | 'clear' | 'reminder'

const piiView = computed<PiiView>(() => {
  const { status, result } = shareCheck.value

  if (status === 'error') {
    return 'reminder'
  }

  if (!result) {
    return 'skeleton'
  }

  if (result.warnings.length > 0) {
    return 'warning'
  }

  return result.checked ? 'clear' : 'reminder'
})

function inferDurationFromExpiresAt(
  expiresAt: string | null,
): ChatShareDuration {
  if (!expiresAt) {
    return 'never'
  }

  const millisecondsPerDay = 24 * 60 * 60 * 1000
  const daysRemaining = Math.round(
    (new Date(expiresAt).getTime() - Date.now()) / millisecondsPerDay,
  )

  if (daysRemaining <= 0.5) {
    return 'hour'
  }

  if (daysRemaining <= 2) {
    return 'day'
  }

  if (daysRemaining <= 10) {
    return 'week'
  }

  if (daysRemaining <= 60) {
    return 'month'
  }

  return 'year'
}

function resetCopiedState() {
  justCopied.value = false

  if (copiedTimeoutId) {
    clearTimeout(copiedTimeoutId)
    copiedTimeoutId = null
  }
}

function resetToDefaults() {
  duration.value = 'never'
  indexable.value = false
  showFiles.value = false
  showMetadata.value = false
  showAuthorAvatar.value = false
  allowBranch.value = false
  includeGoogleContent.value = false
  resetCopiedState()
}

watch(targetChatSlug, (slug) => {
  if (!slug) {
    return
  }

  activeTab.value = 'inside'
  resetToDefaults()
})

watch(share, (nextShare) => {
  if (!nextShare) {
    resetToDefaults()

    return
  }

  duration.value = inferDurationFromExpiresAt(nextShare.expiresAt)
  indexable.value = nextShare.indexable
  showFiles.value = nextShare.showFiles
  showMetadata.value = nextShare.showMetadata
  showAuthorAvatar.value = nextShare.showAuthorAvatar
  allowBranch.value = nextShare.allowBranch
}, { immediate: true })

watch(
  [isModalOpen, targetChatSlug, isLoading, showFiles, isInsideTab],
  (
    [open, slug, loading, shouldShowFiles, isInside],
    _previous,
    onCleanup,
  ) => {
    if (!open || !slug || loading || isInside) {
      return
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => {
      runShareCheck(
        slug,
        {
          showFiles: shouldShowFiles,
          showMetadata: showMetadata.value,
        },
        controller.signal,
      )
    }, JEV_SHARE_CHECK_DEBOUNCE_MS)

    shareCheck.value = { ...shareCheck.value, status: 'pending' }

    onCleanup(() => {
      clearTimeout(timeoutId)
      controller.abort()
    })
  },
  { immediate: true, flush: 'post' },
)

watch(isModalOpen, (open) => {
  if (!modal.value) {
    return
  }

  if (open) {
    modal.value.showModal()

    return
  }

  modal.value.close()
}, { immediate: true, flush: 'post' })

function close() {
  modal.value?.close()
}

function onModalClosed() {
  closeShareModal()
}

async function copyLinkToClipboard(
  url: string,
  options: { silent?: boolean } = {},
) {
  try {
    await navigator.clipboard.writeText(url)

    justCopied.value = true

    if (copiedTimeoutId) {
      clearTimeout(copiedTimeoutId)
    }

    copiedTimeoutId = setTimeout(() => {
      justCopied.value = false
      copiedTimeoutId = null
    }, 2000)
  } catch {
    if (options.silent) {
      return
    }

    useErrorMessage('Failed to copy link')
  }
}

async function onCopyLink() {
  if (!share.value?.url) {
    return
  }

  await copyLinkToClipboard(share.value.url)
}

async function onGenerate() {
  if (!targetChatSlug.value || isLoading.value) {
    return
  }

  const url = await createOrUpdateShare(targetChatSlug.value, {
    duration: duration.value,
    indexable: indexable.value && !targetHoldsGoogleData.value,
    showFiles: showFiles.value,
    showMetadata: showMetadata.value,
    showAuthorAvatar: showAuthorAvatar.value,
    allowBranch: allowBranch.value,
    ...(targetHoldsGoogleData.value
      ? { includeGoogleContent: includeGoogleContent.value }
      : {}),
  })

  if (!url) {
    return
  }

  await copyLinkToClipboard(url, { silent: true })
}

async function onRevoke() {
  if (!targetChatSlug.value || isLoading.value) {
    return
  }

  const result = await useConfirm({
    text: 'Stop sharing this chat?',
    alert: true,
    actions: ['Stop sharing'],
  })

  if (!result) {
    return
  }

  await revokeShare(targetChatSlug.value)
}

onBeforeUnmount(() => {
  if (copiedTimeoutId) {
    clearTimeout(copiedTimeoutId)
  }
})
</script>
