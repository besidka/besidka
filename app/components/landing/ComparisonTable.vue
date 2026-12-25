<template>
  <table
    role="table"
    class="block w-full"
    :style="{ '--comparison-columns': columns.length }"
  >
    <caption class="sr-only">
      {{ caption || 'Feature comparison between Besidka and alternatives' }}
    </caption>

    <thead role="rowgroup" class="block">
      <tr
        role="row"
        class="grid items-end border-b border-base-content/10"
        :class="gridClass"
      >
        <th
          role="columnheader"
          scope="col"
          class="col-span-full md:col-span-1 text-left text-base font-bold
            leading-snug text-base-content"
          :class="heading ? 'pb-1 md:pb-2.5 md:pr-3' : 'max-md:sr-only'"
        >
          <template v-if="heading">
            {{ heading }}
          </template>
          <span v-else class="sr-only">Feature</span>
        </th>
        <th
          v-for="(column, columnIndex) in columns"
          :key="column"
          role="columnheader"
          scope="col"
          class="pb-1.5 text-center text-xs font-bold
            max-[21rem]:text-[0.6875rem] md:py-2.5 md:text-sm"
          :class="[
            columnIndex === 0
              ? 'text-(--color-accent-text) md:rounded-t-xl md:bg-base-100/50'
              : 'text-base-content',
            { 'pt-1.5': heading },
          ]"
        >
          {{ column }}
        </th>
      </tr>
    </thead>

    <tbody role="rowgroup" class="block">
      <tr
        v-for="row in parsedRows"
        :key="row.label"
        role="row"
        class="group/row grid border-b border-base-content/10 last:border-0"
        :class="gridClass"
        data-testid="landing-comparison-row"
      >
        <th
          role="rowheader"
          scope="row"
          class="col-span-full md:col-span-1 md:col-start-1 md:row-start-1
            self-center pt-2.5 md:pr-3 text-left text-sm font-semibold
            leading-5 text-base-content"
          :class="row.details.length ? 'md:pb-0.5' : 'md:pb-2.5'"
        >
          {{ row.label }}
        </th>
        <td
          v-for="(cell, cellIndex) in row.cells"
          :key="cellIndex"
          role="cell"
          class="grid place-content-center py-2 md:py-2.5 px-0.5 text-center
            text-xs md:text-sm leading-4.5 md:row-start-1"
          :class="[
            { 'md:row-span-2': row.details.length },
            cellIndex === 0
              ? 'font-bold text-(--color-accent-text) md:bg-base-100/50 '
                + 'md:group-last/row:rounded-b-xl'
              : 'text-base-content/70',
          ]"
        >
          <template v-if="cell.kind === 'text'">
            <span
              v-for="part in cell.value.split(', ')"
              :key="part"
              class="block"
            >
              {{ part }}
            </span>
          </template>
          <template v-else>
            <Icon
              :name="markIcons[cell.kind]"
              class="text-lg leading-none"
              :class="{
                'text-base-content': cell.kind === 'yes' && cellIndex > 0,
                'text-base-content/50': cell.kind !== 'yes',
              }"
              aria-hidden="true"
            />
            <span class="sr-only">{{ capitalize(cell.value) }}</span>
          </template>
        </td>
        <td
          v-if="row.details.length"
          class="col-span-full md:col-span-1 md:col-start-1 md:row-start-2
            pb-2.5 md:pr-3 text-xs leading-4.5 text-base-content/70"
          aria-hidden="true"
          data-testid="landing-comparison-details"
        >
          <template
            v-for="detail in row.details"
            :key="detail.text"
          >
            <strong class="font-bold text-base-content">
              {{ detail.columns }}:
            </strong>
            {{ `${detail.text}. ` }}
          </template>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup lang="ts">
import { capitalize } from 'vue'
import type { ComparisonRow } from '#shared/types/landing.d'
import type { ComparisonCellKind } from '~/utils/comparison-cell'

/**
 * On a phone the row name takes its own line above the marks, so all columns
 * fit without a sideways scroll. The grid display removes the table meaning in
 * some browsers, hence the explicit roles. The details repeat what the cells
 * say to a screen reader, so they are hidden from it.
 */
const props = withDefaults(defineProps<{
  caption?: string
  heading?: string
  columns?: string[]
  rows?: ComparisonRow[]
}>(), {
  caption: undefined,
  heading: undefined,
  columns: () => [],
  rows: () => [],
})

const gridClass = 'grid-cols-[repeat(var(--comparison-columns),minmax(0,1fr))] '
  + 'md:grid-cols-[minmax(0,1fr)_repeat(var(--comparison-columns),4.875rem)]'

const markIcons: Record<Exclude<ComparisonCellKind, 'text'>, string> = {
  yes: 'lucide:check',
  no: 'lucide:x',
  unlisted: 'lucide:minus',
}

const parsedRows = computed(() => {
  return props.rows.map((row) => {
    const cells = row.values.map(parseComparisonCell)

    return {
      label: row.label,
      cells,
      details: getComparisonDetails(props.columns, cells),
    }
  })
})
</script>
