<template>
  <div class="mb-8 text-center">
    <h1 class="text-4xl font-bold">Storage</h1>
    <h2 class="mt-2">One allowance for everything you keep in Besidka</h2>
    <div
      v-if="hasSpaces"
      class="mt-3 flex justify-center"
    >
      <SpaceBadge />
    </div>
  </div>
  <UiBubble data-testid="storage-page">
    <div class="grid gap-6 p-3 sm:p-4">
      <div
        v-if="hasError"
        role="alert"
        class="alert alert-error alert-soft"
        data-testid="storage-error"
      >
        <Icon
          name="lucide:circle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>Storage did not load.</span>
        <UiButton
          text="Retry"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          data-testid="storage-retry"
          @click="refresh()"
        />
      </div>
      <div
        v-else-if="isSkeletonVisible"
        class="grid gap-4"
        aria-hidden="true"
        data-testid="storage-skeleton"
      >
        <div class="skeleton skeleton--default h-6 w-1/2 rounded-full" />
        <div class="skeleton skeleton--default h-3 w-full rounded-full" />
        <div
          v-for="index in SKELETON_ROWS"
          :key="index"
          class="skeleton skeleton--default h-16 w-full rounded-box"
        />
      </div>
      <template v-else-if="stats">
        <div class="grid gap-2">
          <div class="flex items-center justify-between gap-3">
            <p
              class="text-lg font-bold"
              data-testid="storage-usage-text"
            >
              {{ usageText }}
            </p>
            <span
              class="badge badge-soft"
              :class="percentageBadgeClass"
              data-testid="storage-percentage"
            >
              {{ stats.percentage }}%
            </span>
          </div>
          <progress
            class="progress w-full"
            :class="progressClass"
            :value="progressValue"
            max="100"
            aria-label="Storage used"
            data-testid="storage-progress"
          />
        </div>
        <div
          v-if="isFull"
          role="alert"
          class="alert alert-warning alert-soft"
          data-testid="storage-full-notice"
        >
          <Icon
            name="lucide:triangle-alert"
            size="16"
            class="shrink-0"
            aria-hidden="true"
          />
          <span>
            Storage is full. What you have stays, but new uploads, images,
            documents, artifacts and skills are refused until you free some
            space.
          </span>
        </div>
        <p
          v-if="isEmpty"
          class="rounded-box border border-base-200/70 p-6 text-center text-sm
            text-base-content/70"
          data-testid="storage-empty"
        >
          Nothing is stored yet. Uploaded files, generated images,
          artifacts, project knowledge and skills will show up here.
        </p>
        <ul
          v-else
          class="grid gap-3"
          data-testid="storage-categories"
        >
          <li
            v-for="category in categories"
            :key="category.id"
            class="flex items-center gap-3 rounded-box border
              border-base-200/70 px-3 py-3"
            :data-testid="`storage-category-${category.id}`"
          >
            <span
              class="flex size-10 shrink-0 items-center justify-center
                rounded-field bg-base-200"
            >
              <Icon
                :name="category.meta.icon"
                size="20"
                aria-hidden="true"
              />
            </span>
            <div class="min-w-0 grow">
              <p class="font-medium">{{ category.meta.label }}</p>
              <p
                class="text-sm text-base-content/70"
                :data-testid="`storage-category-${category.id}-summary`"
              >
                {{ category.size }} · {{ category.countText }}
              </p>
              <p class="text-xs text-base-content/60">
                {{ category.meta.hint }}
              </p>
            </div>
            <UiCountdownButton
              v-if="category.canDelete"
              text="Delete all"
              action-text="Deleting all connector images"
              icon-name="lucide:trash-2"
              :icon-size="16"
              size="sm"
              outline
              class="hitslop shrink-0 whitespace-nowrap"
              :disabled="isDeletingConnectorImages"
              :data-testid="`storage-delete-${category.id}`"
              @confirm="deleteConnectorImages"
            />
            <UiButton
              v-else-if="category.canManage"
              :to="category.to"
              text="Manage"
              size="sm"
              mode="default"
              outline
              normal-case
              class="hitslop shrink-0 whitespace-nowrap"
              :data-testid="`storage-manage-${category.id}`"
              @click="category.onManage"
            />
          </li>
        </ul>
        <p
          v-if="hasSpaces"
          class="text-xs text-base-content/60"
          data-testid="storage-spaces-note"
        >
          The totals and "Delete all" cover every space you work in. "Manage"
          opens only the space named at the top of this page.
        </p>
        <p class="text-xs text-base-content/60">
          Data that people store inside an artifact you shared is not counted
          against your allowance.
        </p>
        <div
          class="h-px bg-base-content/10"
          aria-hidden="true"
        />
        <ProfileStoragePolicySection :stats="stats" />
      </template>
    </div>
  </UiBubble>
</template>
<script setup lang="ts">
import type { FileSourceFilter } from '~/types/file-manager'
import { parseError } from 'evlog'
import { formatFileSize } from '#shared/utils/files'

definePageMeta({
  layout: 'profile',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Storage',
  robots: 'noindex, nofollow',
})

const SKELETON_DELAY_MS = 300
const SKELETON_ROWS = 5
const FILE_MANAGER_TARGET_PATH = '/chats/new'
const CONNECTOR_IMAGE_DELETE_MAX_ROUNDS = 100

const { data: stats, status, error, refresh } = await useLazyFetch(
  '/api/v1/storage',
  { key: 'profile-storage' },
)
const artifactsFeature = useFeature('artifacts')
const skillsFeature = useFeature('skills')
const { open: openProfilePhotoModal } = useProfilePhotoModal()
const { requestOpen } = useFilesModalHandoff()
const { hasSpaces } = useSpace()

const isSkeletonVisible = shallowRef<boolean>(false)
const isDeletingConnectorImages = shallowRef<boolean>(false)

const hasError = computed<boolean>(() => {
  return !stats.value && (status.value === 'error' || !!error.value)
})

const progressValue = computed<number>(() => {
  return Math.min(Math.max(stats.value?.percentage ?? 0, 0), 100)
})

const isFull = computed<boolean>(() => {
  return !!stats.value && stats.value.used >= stats.value.total
    && stats.value.total > 0
})

const progressClass = computed<string>(() => {
  return getStorageProgressClass(stats.value?.percentage ?? 0)
})

const percentageBadgeClass = computed<string>(() => {
  return getStorageBadgeClass(stats.value?.percentage ?? 0)
})

const usageText = computed<string>(() => {
  if (!stats.value) {
    return ''
  }

  return `${formatFileSize(stats.value.used)} of `
    + `${formatFileSize(stats.value.total)} used`
})

const isEmpty = computed<boolean>(() => {
  if (!stats.value) {
    return false
  }

  return stats.value.breakdown.categories.every((category) => {
    return category.bytes === 0 && category.count === 0
  })
})

async function deleteConnectorImages() {
  if (isDeletingConnectorImages.value) {
    return
  }

  isDeletingConnectorImages.value = true

  try {
    let deleted = 0
    let hasMore = true

    for (
      let round = 0;
      hasMore && round < CONNECTOR_IMAGE_DELETE_MAX_ROUNDS;
      round++
    ) {
      const result = await $fetch('/api/v1/storage/connector-images/delete', {
        method: 'POST',
      })

      deleted += result.deleted
      hasMore = result.hasMore && result.deleted > 0
    }

    useSuccessMessage(
      deleted === 1
        ? 'Deleted 1 connector image'
        : `Deleted ${deleted} connector images`,
    )
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Connector images were not deleted',
      parsedException.why,
    )
  } finally {
    isDeletingConnectorImages.value = false
    await refresh()
  }
}

async function openFileManager(source: FileSourceFilter) {
  requestOpen('select', FILE_MANAGER_TARGET_PATH, source)

  await navigateTo(FILE_MANAGER_TARGET_PATH)
}

const categories = computed(() => {
  const rows = stats.value?.breakdown.categories ?? []

  return rows.filter((row) => {
    const isHiddenWhenEmpty = row.id === 'googleDrive'
      || row.id === 'profilePhoto'
    const isEmptyHiddenRow = isHiddenWhenEmpty
      && row.count === 0
      && row.bytes === 0

    return isKnownStorageCategory(row.id) && !isEmptyHiddenRow
  }).map((row) => {
    const meta = STORAGE_CATEGORY_META[row.id]
    const hasData = row.count > 0 || row.bytes > 0
    let to: string | undefined
    let onManage: (() => Promise<void>) | undefined
    let canManage = hasData
    const canDelete = hasData && meta.action === 'connector-images-delete'

    if (meta.action === 'files-assistant') {
      onManage = () => openFileManager('assistant')
    } else if (meta.action === 'files-upload') {
      onManage = () => openFileManager('upload')
    } else if (meta.action === 'artifacts') {
      to = '/chats/artifacts'
      canManage = canManage && artifactsFeature.value.active
    } else if (meta.action === 'skills') {
      to = '/chats/skills'
      canManage = canManage && skillsFeature.value.active
    } else if (meta.action === 'profile-photo') {
      onManage = async () => {
        openProfilePhotoModal()
      }
    } else {
      to = '/chats/projects'
    }

    return {
      id: row.id,
      meta,
      size: formatFileSize(row.bytes),
      countText: formatStorageCount(row.id, row.count),
      canManage,
      canDelete,
      to,
      onManage,
    }
  })
})

watch(status, (current, _previous, onCleanup) => {
  if (!import.meta.client || current !== 'pending' || stats.value) {
    isSkeletonVisible.value = false

    return
  }

  const timer = setTimeout(() => {
    isSkeletonVisible.value = true
  }, SKELETON_DELAY_MS)

  onCleanup(() => {
    clearTimeout(timer)
    isSkeletonVisible.value = false
  })
}, { immediate: true })
</script>
