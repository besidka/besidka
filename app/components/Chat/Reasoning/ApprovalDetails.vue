<template>
  <div
    class="flex flex-col gap-4 p-4 text-sm"
    data-testid="tool-approval-details"
  >
    <section class="flex flex-col gap-1">
      <h3 class="font-medium">
        {{ title }}
      </h3>
      <p
        v-if="summaryLine"
        class="break-words text-base-content/80"
      >
        {{ summaryLine }}
      </p>
      <p
        v-if="usesOrganizationAccount"
        class="break-words text-base-content/80"
        data-testid="approval-details-account"
      >
        {{ ORGANIZATION_ACCOUNT_TEXT }}
      </p>
      <p class="break-words text-base-content/70">
        {{ reasonText }}
      </p>
    </section>
    <section
      v-if="calendarEvent"
      class="flex flex-col gap-1"
    >
      <h4 class="text-xs font-medium text-base-content/70">
        Event
      </h4>
      <ChatReasoningCalendarEvent :view="calendarEvent" />
    </section>
    <section
      v-if="driveChange"
      class="flex flex-col gap-1"
    >
      <h4
        class="text-xs font-medium text-base-content/70"
        data-testid="approval-details-drive-heading"
      >
        {{ getDriveChangeHeading(driveChange) }}
      </h4>
      <ChatReasoningDriveChange :view="driveChange" />
    </section>
    <section
      v-if="docsChange"
      class="flex flex-col gap-1"
    >
      <h4 class="text-xs font-medium text-base-content/70">
        {{ docsHeading }}
      </h4>
      <ChatReasoningDocsChange :view="docsChange" />
    </section>
    <section
      v-if="sheetsChange"
      class="flex flex-col gap-1"
    >
      <h4 class="text-xs font-medium text-base-content/70">
        Spreadsheet changes
      </h4>
      <ChatReasoningSheetsChange :view="sheetsChange" />
    </section>
    <section
      v-if="gmailDraft"
      class="flex flex-col gap-1"
    >
      <h4 class="text-xs font-medium text-base-content/70">
        Draft
      </h4>
      <ChatReasoningGmailDraft :view="gmailDraft" />
    </section>
    <section
      v-if="preview"
      class="flex flex-col gap-1"
    >
      <h4 class="text-xs font-medium text-base-content/70">
        {{ getApprovalPreviewLabel(toolName) }}
      </h4>
      <p
        class="overflow-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 text-xs"
        data-testid="tool-approval-details-preview"
      >{{ preview }}</p>
    </section>
    <section class="flex flex-col gap-1">
      <h4 class="text-xs font-medium text-base-content/70">
        Tool
      </h4>
      <p
        class="break-all font-mono text-xs"
        data-testid="tool-approval-details-tool"
      >
        {{ toolName }}
      </p>
    </section>
    <section class="flex flex-col gap-1">
      <h4 class="text-xs font-medium text-base-content/70">
        Arguments
        <span
          v-if="isShortened"
          class="font-normal"
        >· Shown shortened</span>
      </h4>
      <pre
        v-if="argumentsText"
        class="overflow-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 text-xs"
        data-testid="tool-approval-details-arguments"
      >{{ argumentsText }}</pre>
      <p
        v-else
        class="text-xs text-base-content/60"
      >
        No arguments
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { readCreateEventApprovalView } from '#shared/utils/google-calendar-event'
import type { CalendarEventApprovalView } from '#shared/utils/google-calendar-event'
import { GOOGLE_GMAIL_CREATE_DRAFT_TOOL_NAME } from '#shared/utils/google-gmail-tools'
import { readGmailDraftApprovalView } from '#shared/utils/google-gmail-draft-view'
import type { GmailDraftApprovalView } from '#shared/utils/google-gmail-draft-view'
import {
  getDriveChangeHeading,
  readDriveWriteApprovalView,
} from '#shared/utils/google-drive-write'
import type { DriveWriteApprovalView } from '#shared/utils/google-drive-write'
import { readDocsApprovalView } from '#shared/utils/google-docs-edit'
import type { GoogleDocsApprovalView } from '#shared/utils/google-docs-edit'
import { readSheetsApprovalView } from '#shared/utils/google-sheets-edit'
import type { GoogleSheetsApprovalView } from '#shared/utils/google-sheets-edit'
import { ORGANIZATION_ACCOUNT_TEXT } from '#shared/utils/organization-connectors'
import { readApprovalDriveNames } from '#shared/utils/tool-approval-parts'
import type { DriveNames } from '#shared/utils/tool-approval-parts'
import { getApprovalPreviewLabel } from '~/utils/tool-approval-step'

const props = defineProps<{
  title: string
  toolName: string
  summaryLine: string
  reasonText: string
  input: unknown
  isShortened: boolean
  preview?: string
  driveNames?: DriveNames
  usesOrganizationAccount?: boolean
}>()

const driveChange = computed<DriveWriteApprovalView | null>(() => {
  return readDriveWriteApprovalView(
    props.toolName,
    props.input,
    readApprovalDriveNames(props.driveNames),
  )
})

const calendarEvent = computed<CalendarEventApprovalView | null>(() => {
  return readCreateEventApprovalView(props.toolName, props.input)
})

const docsChange = computed<GoogleDocsApprovalView | null>(() => {
  return readDocsApprovalView(props.toolName, props.input)
})

const sheetsChange = computed<GoogleSheetsApprovalView | null>(() => {
  return readSheetsApprovalView(props.toolName, props.input)
})

const docsHeading = computed<string>(() => {
  return docsChange.value?.kind === 'docs-edit'
    ? 'Suggested changes'
    : 'New content'
})

const gmailDraft = computed<GmailDraftApprovalView | null>(() => {
  return props.toolName.toLowerCase() === GOOGLE_GMAIL_CREATE_DRAFT_TOOL_NAME
    ? readGmailDraftApprovalView(props.input)
    : null
})

const argumentsText = computed<string>(() => {
  const { input } = props

  if (input === undefined || input === null) {
    return ''
  }

  if (typeof input === 'string') {
    return input
  }

  try {
    const text = JSON.stringify(input, null, 2)

    return text === '{}' ? '' : text
  } catch {
    return ''
  }
})
</script>
