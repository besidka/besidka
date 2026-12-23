<template>
  <div
    class="min-w-0 rounded-box bg-base-200 p-2 text-xs"
    data-testid="reasoning-approval-step-sheets-change"
  >
    <ol
      class="flex max-h-60 flex-col gap-2 overflow-auto rounded-box outline-offset-2 focus:outline-2 focus:outline-accent"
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
          v-if="change.before"
          class="min-w-0 whitespace-pre-wrap break-words line-through decoration-error/70"
          data-testid="reasoning-approval-step-sheets-change-before"
        >{{ change.before }}</p>
        <p
          class="min-w-0 whitespace-pre-wrap break-words font-medium"
          data-testid="reasoning-approval-step-sheets-change-after"
        >{{ describeAfter(change) }}</p>
      </li>
    </ol>
    <p
      class="mt-2 text-base-content/60"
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

  return change.after || '(empty)'
}
</script>
