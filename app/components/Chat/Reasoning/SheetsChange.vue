<template>
  <div
    class="min-w-0 rounded-box bg-base-200 p-1 text-xs"
    data-testid="reasoning-approval-step-sheets-change"
  >
    <div class="rounded-box focus-within:outline-2 focus-within:outline-accent">
      <ol
        class="scroll-list flex max-h-60 flex-col gap-2 focus:outline-none"
        tabindex="0"
        role="region"
        aria-label="Spreadsheet changes"
        data-testid="reasoning-approval-step-sheets-change-list"
      >
        <li
          v-for="(change, index) in view.changes"
          :key="index"
          class="flex min-w-0 flex-col gap-0.5"
          data-testid="reasoning-approval-step-sheets-change-item"
        >
          <p class="min-w-0 break-words text-base-content/60">
            {{ index + 1 }}. {{ describePlace(change) }}
          </p>
          <p
            v-if="change.type === 'set_cell'"
            class="min-w-0 whitespace-pre-wrap break-words"
            :class="change.before.trim()
              ? 'line-through decoration-error/70'
              : 'text-base-content/60'"
            data-testid="reasoning-approval-step-sheets-change-before"
          >{{ describeValue(change.before) }}</p>
          <p
            class="min-w-0 whitespace-pre-wrap break-words font-medium"
            data-testid="reasoning-approval-step-sheets-change-after"
          >{{ describeAfter(change) }}</p>
        </li>
      </ol>
    </div>
    <p
      class="mt-1 px-1 pb-1 text-base-content/60"
      data-testid="reasoning-approval-step-sheets-change-note"
    >
      Changes the original spreadsheet. The earlier state stays in its version
      history in Google Sheets.
    </p>
  </div>
</template>

<script setup lang="ts">
import { GOOGLE_SHEETS_AUTOMATIC_FORMAT } from '#shared/utils/google-sheets-edit'
import type {
  GoogleSheetsApprovalChangeView,
  GoogleSheetsApprovalView,
} from '#shared/utils/google-sheets-edit'

defineProps<{
  view: GoogleSheetsApprovalView
}>()

function describePlace(change: GoogleSheetsApprovalChangeView): string {
  return change.type === 'set_format'
    ? `${change.place}: number format`
    : change.place
}

function describeAfter(change: GoogleSheetsApprovalChangeView): string {
  if (change.type === 'set_format') {
    return change.after === GOOGLE_SHEETS_AUTOMATIC_FORMAT
      ? 'Automatic (numbers as they were typed)'
      : change.after
  }

  return describeValue(change.after)
}

function describeValue(value: string): string {
  if (value === '') {
    return '(empty)'
  }

  return value.trim() === '' ? '(spaces)' : value
}
</script>
