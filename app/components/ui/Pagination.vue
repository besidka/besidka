<template>
  <nav
    v-if="pageCount > 1"
    aria-label="Pagination"
    class="flex flex-wrap items-center justify-center gap-4"
    data-testid="pagination"
  >
    <NuxtLink
      v-if="page > 1"
      :to="to(page - 1)"
      class="btn btn-sm hitslop"
      rel="prev"
      data-testid="pagination-previous"
    >
      <Icon
        name="lucide:chevron-left"
        size="16"
        aria-hidden="true"
      />
      Previous
    </NuxtLink>
    <span
      v-else
      class="btn btn-sm btn-disabled hitslop"
      aria-disabled="true"
    >
      <Icon
        name="lucide:chevron-left"
        size="16"
        aria-hidden="true"
      />
      Previous
    </span>
    <ul class="flex items-center gap-4 max-sm:hidden">
      <li
        v-for="item in items"
        :key="item.key"
      >
        <span
          v-if="item.page === null"
          class="px-1 text-base-content/70"
          aria-hidden="true"
        >
          …
        </span>
        <NuxtLink
          v-else
          :to="to(item.page)"
          class="btn btn-sm hitslop min-w-8 tabular-nums"
          :class="{ 'btn-active btn-primary': item.page === page }"
          :aria-current="item.page === page ? 'page' : undefined"
          :aria-label="`Page ${item.page}`"
          :data-testid="`pagination-page-${item.page}`"
        >
          {{ item.page }}
        </NuxtLink>
      </li>
    </ul>
    <span
      class="text-sm text-base-content/70 tabular-nums sm:hidden"
      data-testid="pagination-status"
    >
      Page {{ page }} of {{ pageCount }}
    </span>
    <NuxtLink
      v-if="page < pageCount"
      :to="to(page + 1)"
      class="btn btn-sm hitslop"
      rel="next"
      data-testid="pagination-next"
    >
      Next
      <Icon
        name="lucide:chevron-right"
        size="16"
        aria-hidden="true"
      />
    </NuxtLink>
    <span
      v-else
      class="btn btn-sm btn-disabled hitslop"
      aria-disabled="true"
    >
      Next
      <Icon
        name="lucide:chevron-right"
        size="16"
        aria-hidden="true"
      />
    </span>
  </nav>
</template>
<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

interface PaginationItem {
  key: string
  page: number | null
}

const props = defineProps<{
  page: number
  pageCount: number
  to: (page: number) => RouteLocationRaw
}>()

const items = computed<PaginationItem[]>(() => {
  const pages = new Set<number>([
    1,
    props.pageCount,
    props.page - 1,
    props.page,
    props.page + 1,
  ])
  const sorted = [...pages]
    .filter((page) => {
      return page >= 1 && page <= props.pageCount
    })
    .sort((left, right) => {
      return left - right
    })
  const result: PaginationItem[] = []

  sorted.forEach((page, index) => {
    const previous = sorted[index - 1]

    if (previous !== undefined && page - previous > 1) {
      result.push({ key: `gap-${page}`, page: null })
    }

    result.push({ key: `page-${page}`, page })
  })

  return result
})
</script>
