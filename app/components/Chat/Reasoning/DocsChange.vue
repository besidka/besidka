<template>
  <div
    class="min-w-0 rounded-box bg-base-200 p-1 text-xs"
    data-testid="reasoning-approval-step-docs-change"
  >
    <template v-if="view.kind === 'docs-edit'">
      <div class="rounded-box focus-within:outline-2 focus-within:outline-accent">
        <ol
          class="scroll-list flex max-h-60 flex-col gap-2 focus:outline-none"
          tabindex="0"
          role="region"
          aria-label="Suggested changes"
          data-testid="reasoning-approval-step-docs-change-list"
        >
          <li
            v-for="(change, index) in view.changes"
            :key="index"
            class="flex min-w-0 flex-col gap-0.5"
            data-testid="reasoning-approval-step-docs-change-item"
          >
            <p class="text-base-content/60">
              {{ index + 1 }}. {{ describeChange(change) }}
            </p>
            <p
              class="min-w-0 whitespace-pre-wrap break-words"
              :class="change.type === 'insert_after'
                ? 'text-base-content/60'
                : 'line-through decoration-error/70'"
              data-testid="reasoning-approval-step-docs-change-before"
            >{{ change.before }}</p>
            <p
              v-if="change.after"
              class="min-w-0 whitespace-pre-wrap break-words font-medium"
              data-testid="reasoning-approval-step-docs-change-after"
            >{{ change.after }}</p>
          </li>
        </ol>
      </div>
      <div
        v-if="view.isShared"
        class="mt-1 px-1 pb-1"
        data-testid="reasoning-approval-step-docs-change-shared"
      >
        <p class="font-medium text-warning">
          Other people will see these suggestions
        </p>
        <p class="mt-0.5 text-base-content/60">
          This Doc is shared or belongs to someone else. Everyone who can
          comment on it or edit it sees them at once, with your name, and
          Google may email the owner. Nothing is overwritten: the owner or
          an editor accepts or rejects each one.
        </p>
      </div>
      <p
        v-else
        class="mt-1 px-1 pb-1 text-base-content/60"
        data-testid="reasoning-approval-step-docs-change-note"
      >
        Added as suggestions. Nothing is overwritten: you accept or reject
        each one in Google Docs.
      </p>
    </template>
    <div
      v-else
      class="p-1"
    >
      <p class="text-base-content/60">
        New content · {{ lineCountText }}
      </p>
      <p
        class="mt-0.5 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-box outline-offset-2 focus:outline-2 focus:outline-accent"
        tabindex="0"
        role="region"
        aria-label="New document content"
        data-testid="reasoning-approval-step-docs-change-content"
      >{{ view.content }}</p>
      <p class="mt-2 font-medium text-warning">
        This replaces the whole document:
      </p>
      <ul
        class="mt-0.5 list-disc pl-4 text-base-content/70"
        data-testid="reasoning-approval-step-docs-change-losses"
      >
        <li
          v-for="loss in view.losses"
          :key="loss"
        >
          {{ loss }}
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import type {
  GoogleDocsApprovalView,
  GoogleDocsEditApprovalChangeView,
} from '#shared/utils/google-docs-edit'

const props = defineProps<{
  view: GoogleDocsApprovalView
}>()

function describeChange(change: GoogleDocsEditApprovalChangeView): string {
  if (change.type === 'insert_after') {
    return 'Add a paragraph after'
  }

  if (change.type === 'delete') {
    return 'Remove'
  }

  return change.all ? 'Replace every match' : 'Replace'
}

const lineCountText = computed<string>(() => {
  if (props.view.kind !== 'docs-replace') {
    return ''
  }

  const count = props.view.content.split('\n').length

  return count === 1 ? '1 line' : `${count} lines`
})
</script>
