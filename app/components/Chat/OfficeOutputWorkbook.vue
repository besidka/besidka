<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-3"
    data-testid="office-output-workbook"
  >
    <p
      v-for="(note, noteIndex) in workbook.notes"
      :key="`note-${noteIndex}`"
      class="text-xs text-base-content/60"
      data-testid="office-output-workbook-note"
    >
      {{ note }}
    </p>
    <div
      v-if="hasTabs"
      role="tablist"
      aria-label="Sheets"
      class="tabs tabs-box max-w-full flex-nowrap overflow-x-auto"
      data-testid="office-output-workbook-tabs"
      @keydown="onTabKeydown"
    >
      <button
        v-for="(sheet, sheetIndex) in workbook.sheets"
        :id="`${tabsId}-tab-${sheetIndex}`"
        :key="`sheet-tab-${sheetIndex}`"
        type="button"
        role="tab"
        class="tab shrink-0"
        :class="[
          `js-office-workbook-tab-${sheetIndex}`,
          { 'tab-active': activeIndex === sheetIndex },
        ]"
        :aria-selected="activeIndex === sheetIndex"
        :aria-controls="`${tabsId}-panel`"
        :tabindex="activeIndex === sheetIndex ? 0 : -1"
        :data-testid="`office-output-workbook-tab-${sheetIndex}`"
        @click="selectedIndex = sheetIndex"
      >
        {{ sheet.name }}
      </button>
    </div>
    <h4
      v-else
      class="text-sm font-semibold break-words"
      data-testid="office-output-workbook-sheet-name"
    >
      {{ activeSheet.name }}
    </h4>
    <div
      :id="`${tabsId}-panel`"
      :role="hasTabs ? 'tabpanel' : undefined"
      :aria-labelledby="hasTabs ? `${tabsId}-tab-${activeIndex}` : undefined"
      class="grid grid-cols-[minmax(0,1fr)] gap-2"
      data-testid="office-output-workbook-panel"
    >
      <p
        v-for="(fact, factIndex) in activeSheet.facts"
        :key="`fact-${factIndex}`"
        class="text-xs text-base-content/60"
        data-testid="office-output-workbook-fact"
      >
        {{ fact }}
      </p>
      <div
        v-if="activeSheet.rows.length > 0"
        class="max-h-[60vh] max-w-full overflow-auto rounded-box border border-base-300"
        tabindex="0"
        role="region"
        :aria-label="`${activeSheet.name} values`"
        data-testid="office-output-workbook-table"
      >
        <table class="table table-xs table-pin-rows table-pin-cols">
          <thead>
            <tr>
              <th scope="col">
                <span class="sr-only">Row</span>
              </th>
              <th
                v-for="(column, columnIndex) in activeSheet.columns"
                :key="`column-${columnIndex}`"
                scope="col"
                class="text-center whitespace-nowrap"
              >
                {{ column }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(row, rowIndex) in activeSheet.rows"
              :key="`row-${rowIndex}`"
              data-testid="office-output-workbook-row"
            >
              <th
                scope="row"
                class="text-right font-normal text-base-content/60"
              >
                {{ row.row }}
              </th>
              <td
                v-for="(_cell, columnIndex) in activeSheet.columns"
                :key="`cell-${rowIndex}-${columnIndex}`"
                class="whitespace-nowrap"
              >
                {{ row.cells[columnIndex] ?? '' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p
        v-else
        class="text-xs text-base-content/70"
        data-testid="office-output-workbook-empty"
      >
        No values to show in this sheet.
      </p>
      <p
        v-if="limitNote"
        class="text-xs text-base-content/60"
        data-testid="office-output-workbook-limit"
      >
        {{ limitNote }}
      </p>
      <p
        v-if="activeSheet.valuesNote"
        class="text-xs text-warning"
        data-testid="office-output-workbook-values-note"
      >
        {{ activeSheet.valuesNote }}
      </p>
      <p
        class="text-xs text-base-content/60"
        data-testid="office-output-workbook-disclaimer"
      >
        Values as last saved in the file; formulas are not recalculated.
      </p>
      <details
        v-for="section in activeSheet.sections"
        :key="`section-${section.title}`"
        class="rounded-box border border-base-300 px-3 py-2"
        data-testid="office-output-workbook-section"
      >
        <summary class="cursor-pointer text-xs font-medium">
          {{ section.title }}
          <span class="text-base-content/60">
            ({{ section.lines.length }})
          </span>
        </summary>
        <ul class="mt-2 grid max-h-60 gap-1 overflow-auto font-mono text-xs">
          <li
            v-for="(line, lineIndex) in section.lines"
            :key="`line-${lineIndex}`"
            class="break-words"
          >
            {{ line }}
          </li>
        </ul>
      </details>
    </div>
    <details
      v-if="workbook.names.length > 0"
      class="rounded-box border border-base-300 px-3 py-2"
      data-testid="office-output-workbook-names"
    >
      <summary class="cursor-pointer text-xs font-medium">
        Named ranges
        <span class="text-base-content/60">
          ({{ workbook.names.length }})
        </span>
      </summary>
      <ul class="mt-2 grid max-h-60 gap-1 overflow-auto font-mono text-xs">
        <li
          v-for="(name, nameIndex) in workbook.names"
          :key="`name-${nameIndex}`"
          class="break-words"
        >
          {{ name }}
        </li>
      </ul>
    </details>
    <p
      v-if="workbook.isTruncated"
      class="text-xs text-warning"
      data-testid="office-output-workbook-truncated"
    >
      The workbook is large; the rest of it is not shown.
    </p>
  </div>
</template>

<script setup lang="ts">
import type { WorkbookView, WorkbookViewSheet } from '~/utils/workbook-map-view'

const props = defineProps<{
  workbook: WorkbookView
}>()

const tabsId = useId()
const selectedIndex = shallowRef<number>(0)

const hasTabs = computed<boolean>(() => props.workbook.sheets.length > 1)

const activeIndex = computed<number>(() => {
  return Math.min(
    selectedIndex.value,
    Math.max(props.workbook.sheets.length - 1, 0),
  )
})

const activeSheet = computed<WorkbookViewSheet>(() => {
  return props.workbook.sheets[activeIndex.value] as WorkbookViewSheet
})

const limitNote = computed<string | null>(() => {
  const sheet = activeSheet.value
  const parts: string[] = []

  if (sheet.totalRows > sheet.rows.length) {
    parts.push(
      `first ${sheet.rows.length.toLocaleString('en-US')} of `
      + `${sheet.totalRows.toLocaleString('en-US')} rows`,
    )
  }

  if (sheet.totalColumns > sheet.columns.length) {
    parts.push(
      `first ${sheet.columns.length.toLocaleString('en-US')} of `
      + `${sheet.totalColumns.toLocaleString('en-US')} columns`,
    )
  }

  return parts.length > 0 ? `Showing ${parts.join(' and ')}.` : null
})

async function onTabKeydown(event: KeyboardEvent) {
  const lastIndex = props.workbook.sheets.length - 1
  let nextIndex: number

  if (event.key === 'ArrowRight') {
    nextIndex = activeIndex.value >= lastIndex ? 0 : activeIndex.value + 1
  } else if (event.key === 'ArrowLeft') {
    nextIndex = activeIndex.value <= 0 ? lastIndex : activeIndex.value - 1
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = lastIndex
  } else {
    return
  }

  event.preventDefault()
  selectedIndex.value = nextIndex

  const tabList = event.currentTarget as HTMLElement

  await nextTick()

  tabList
    .querySelector<HTMLElement>(`.js-office-workbook-tab-${nextIndex}`)
    ?.focus()
}
</script>
