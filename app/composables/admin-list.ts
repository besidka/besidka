import type { Component } from 'vue'

interface AdminListPage {
  page: number
  pageSize: number
  pageCount: number
  total: number
}

interface AdminListOptions {
  /** The query parameter with the number of the open row. */
  panelParam: string
  viewKeyPrefix: string
  buildPanel: (id: number) => {
    title: string
    component: Component
    props: Record<string, unknown>
  }
}

/**
 * A list of the admin area whose page, search and open row live in the URL.
 * The open row shows in the side panel.
 */
export function useAdminList(options: AdminListOptions) {
  const route = useRoute()
  const { panelParam, viewKeyPrefix } = options

  const currentPage = computed<number>(() => {
    return parseAdminListPage(route.query.page)
  })
  const searchQuery = computed<string>(() => {
    return typeof route.query.q === 'string' ? route.query.q.trim() : ''
  })
  const searchText = shallowRef<string>(searchQuery.value)

  const listQuery = computed(() => {
    return {
      page: currentPage.value,
      q: searchQuery.value || undefined,
    }
  })

  const applySearch = useDebounceFn(async (text: string) => {
    const trimmed = text.trim()

    if (trimmed === searchQuery.value) {
      return
    }

    await navigateTo({
      query: {
        q: trimmed || undefined,
        [panelParam]: route.query[panelParam],
      },
    }, { replace: true })
  }, 300)

  watch(searchText, (text) => {
    applySearch(text)
  })

  watch(searchQuery, (query) => {
    if (query !== searchText.value.trim()) {
      searchText.value = query
    }
  })

  const sidePanel = useSidePanel()

  const openId = computed<number | null>(() => {
    const value = route.query[panelParam]
    const raw = Array.isArray(value) ? value[0] : value

    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
      return null
    }

    const id = Number(raw)

    return Number.isSafeInteger(id) && id > 0 ? id : null
  })

  function isOwnView(viewKey: string | null): boolean {
    return viewKey?.startsWith(viewKeyPrefix) ?? false
  }

  function syncPanelWithRoute() {
    const id = openId.value
    const currentKey = sidePanel.viewKey.value

    if (id === null) {
      if (isOwnView(currentKey)) {
        sidePanel.close()
      }

      return
    }

    const viewKey = `${viewKeyPrefix}${id}`

    if (currentKey === viewKey) {
      return
    }

    sidePanel.open({ viewKey, mode: 'detail', ...options.buildPanel(id) })
  }

  onMounted(() => {
    syncPanelWithRoute()
  })

  watch(openId, () => {
    syncPanelWithRoute()
  })

  watch(sidePanel.viewKey, async (viewKey) => {
    if (openId.value === null || isOwnView(viewKey)) {
      return
    }

    await navigateTo({
      query: { ...route.query, [panelParam]: undefined },
    }, { replace: true })
  })

  onBeforeUnmount(() => {
    if (isOwnView(sidePanel.viewKey.value)) {
      sidePanel.close()
    }
  })

  function rowLink(id: number) {
    return { query: { ...route.query, [panelParam]: String(id) } }
  }

  async function onRowClick(event: MouseEvent, id: number) {
    const target = event.target as HTMLElement | null

    if (target?.closest('a, button') || window.getSelection()?.toString()) {
      return
    }

    await navigateTo(rowLink(id))
  }

  function pageLink(page: number) {
    return {
      query: {
        ...route.query,
        page: page > 1 ? String(page) : undefined,
      },
    }
  }

  /** A page past the last one, for example after a deletion, goes back. */
  function keepPageInRange(list: Ref<AdminListPage | null | undefined>) {
    watch(list, async (value) => {
      if (!value || value.page <= value.pageCount) {
        return
      }

      await navigateTo(pageLink(value.pageCount), { replace: true })
    }, { immediate: true })
  }

  return {
    searchQuery,
    searchText,
    listQuery,
    rowLink,
    onRowClick,
    pageLink,
    keepPageInRange,
  }
}
