import type { ShallowRef } from 'vue'

const MOBILE_BREAKPOINT_QUERY = '(max-width: 39.999rem)'
const MOBILE_BOTTOM_RESERVE_PX = 96
const MENU_GAP_PX = 16
const SCREEN_MARGIN_PX = 8
const CUT_ROW_RATIO = 0.75
const FREE_HEIGHT_PROPERTY = '--dropdown-free-height'

/**
 * A list that ends right after a row looks complete, and the items below it
 * look missing. So it ends inside the last row that fits, under its label.
 */
function getCutHeight(list: HTMLElement, freeHeight: number): number {
  const listRect = list.getBoundingClientRect()
  const scale = listRect.height / list.offsetHeight || 1
  const rows = [...list.querySelectorAll(':scope > li > *')]
  const cutHeights = rows.map((row) => {
    const rowRect = row.getBoundingClientRect()
    const rowCut = rowRect.top + rowRect.height * CUT_ROW_RATIO

    return Math.round((rowCut - listRect.top) / scale)
  })

  return cutHeights.findLast(height => height <= freeHeight) ?? freeHeight
}

export function useDropdownPlacement(
  dropdownRef: Readonly<ShallowRef<HTMLDetailsElement | null>>,
) {
  const isFlippedUp = shallowRef<boolean>(false)
  const isStartAligned = shallowRef<boolean>(false)

  function getBottomReserve(): number {
    const isMobile = window.matchMedia?.(MOBILE_BREAKPOINT_QUERY)?.matches

    return isMobile ? MOBILE_BOTTOM_RESERVE_PX : 0
  }

  function updatePlacement() {
    const dropdown = dropdownRef.value
    const trigger = dropdown?.querySelector('summary')
    const menu = dropdown?.querySelector<HTMLElement>('.dropdown-content')

    if (!dropdown?.open || !trigger || !menu) {
      return
    }

    dropdown.style.removeProperty(FREE_HEIGHT_PROPERTY)

    const visualViewport = window.visualViewport
    const viewportTop = visualViewport?.offsetTop ?? 0
    const viewportHeight = visualViewport?.height ?? window.innerHeight
    const triggerRect = trigger.getBoundingClientRect()
    const spaceBelow = viewportTop
      + viewportHeight
      - getBottomReserve()
      - triggerRect.bottom
    const spaceAbove = triggerRect.top - viewportTop

    isFlippedUp.value = menu.offsetHeight > spaceBelow
      && spaceAbove > spaceBelow

    isStartAligned.value = triggerRect.right - menu.offsetWidth
      < SCREEN_MARGIN_PX

    const freeHeight = (isFlippedUp.value ? spaceAbove : spaceBelow)
      - MENU_GAP_PX

    const list = menu.querySelector<HTMLElement>('.menu') ?? menu

    if (list.offsetHeight > freeHeight) {
      dropdown.style.setProperty(
        FREE_HEIGHT_PROPERTY,
        `${getCutHeight(list, freeHeight)}px`,
      )
    }
  }

  return {
    isFlippedUp,
    isStartAligned,
    updatePlacement,
  }
}
