import type { Directive, DirectiveBinding } from 'vue'

export type TooltipSide = 'top' | 'bottom'

export type TooltipValue = string | null | undefined | false

type TooltipElement = HTMLElement & {
  __tooltipCleanup?: () => void
}

const VIEWPORT_MARGIN = 8

let tooltipHost: HTMLDivElement | null = null
let tooltipContent: HTMLDivElement | null = null
let activeElement: TooltipElement | null = null
let isGlobalListenerAttached = false

function resolveText(value: TooltipValue): string {
  if (typeof value !== 'string') {
    return ''
  }

  return value.trim()
}

function resolveSide(
  binding: DirectiveBinding<TooltipValue>,
): TooltipSide {
  return binding.arg === 'bottom' ? 'bottom' : 'top'
}

function supportsPopover(element: HTMLElement): boolean {
  return typeof element.showPopover === 'function'
}

function ensureHost(): {
  host: HTMLDivElement
  content: HTMLDivElement
} {
  if (tooltipHost && tooltipContent && tooltipHost.isConnected) {
    return { host: tooltipHost, content: tooltipContent }
  }

  const host = document.createElement('div')
  const content = document.createElement('div')

  host.className = 'js-app-tooltip app-tooltip tooltip'
  host.setAttribute('aria-hidden', 'true')

  if (supportsPopover(host)) {
    host.popover = 'manual'
  }

  content.className = 'tooltip-content'
  host.appendChild(content)
  document.body.appendChild(host)

  tooltipHost = host
  tooltipContent = content

  return { host, content }
}

function isHostOpen(host: HTMLDivElement): boolean {
  if (!supportsPopover(host)) {
    return false
  }

  try {
    return host.matches(':popover-open')
  } catch {
    return false
  }
}

export function hideTooltip() {
  activeElement = null

  if (!tooltipHost) {
    return
  }

  tooltipHost.classList.remove('tooltip-open')

  if (isHostOpen(tooltipHost)) {
    tooltipHost.hidePopover()
  }
}

function placeTooltip(
  host: HTMLDivElement,
  content: HTMLDivElement,
  side: TooltipSide,
) {
  host.classList.remove('tooltip-top', 'tooltip-bottom')
  host.classList.add(`tooltip-${side}`)
  content.style.translate = ''

  const bubble = content.getBoundingClientRect()
  const overflowsTop = side === 'top' && bubble.top < VIEWPORT_MARGIN
  const overflowsBottom = side === 'bottom'
    && bubble.bottom > window.innerHeight - VIEWPORT_MARGIN

  if (overflowsTop || overflowsBottom) {
    const flippedSide: TooltipSide = side === 'top' ? 'bottom' : 'top'

    host.classList.remove(`tooltip-${side}`)
    host.classList.add(`tooltip-${flippedSide}`)
  }

  const placedBubble = content.getBoundingClientRect()
  const rightLimit = window.innerWidth - VIEWPORT_MARGIN
  let shift = 0

  if (placedBubble.left < VIEWPORT_MARGIN) {
    shift = VIEWPORT_MARGIN - placedBubble.left
  } else if (placedBubble.right > rightLimit) {
    shift = rightLimit - placedBubble.right
  }

  if (shift !== 0) {
    content.style.translate = `${Math.round(shift)}px 0`
  }
}

function showTooltip(element: TooltipElement) {
  const text = element.dataset.tooltip

  if (!text) {
    hideTooltip()

    return
  }

  const { host, content } = ensureHost()
  const rect = element.getBoundingClientRect()
  const side: TooltipSide = element.dataset.tooltipSide === 'bottom'
    ? 'bottom'
    : 'top'

  activeElement = element
  host.classList.remove('tooltip-open')
  content.textContent = text

  host.style.left = `${rect.left}px`
  host.style.top = `${rect.top}px`
  host.style.width = `${rect.width}px`
  host.style.height = `${rect.height}px`

  if (supportsPopover(host)) {
    if (isHostOpen(host)) {
      host.hidePopover()
    }

    host.showPopover()
  }

  placeTooltip(host, content, side)

  requestAnimationFrame(() => {
    if (activeElement !== element) {
      return
    }

    host.classList.add('tooltip-open')
  })
}

function attachGlobalListeners() {
  if (isGlobalListenerAttached) {
    return
  }

  isGlobalListenerAttached = true

  window.addEventListener('scroll', () => {
    if (activeElement) {
      hideTooltip()
    }
  }, { capture: true, passive: true })

  window.addEventListener('resize', () => {
    if (activeElement) {
      hideTooltip()
    }
  }, { passive: true })

  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && activeElement) {
      hideTooltip()
    }
  })
}

function syncAttributes(
  element: TooltipElement,
  binding: DirectiveBinding<TooltipValue>,
) {
  const text = resolveText(binding.value)

  if (!text) {
    delete element.dataset.tooltip
    delete element.dataset.tooltipSide
    element.removeAttribute('aria-description')

    if (activeElement === element) {
      hideTooltip()
    }

    return
  }

  element.dataset.tooltip = text

  if (resolveSide(binding) === 'bottom') {
    element.dataset.tooltipSide = 'bottom'
  } else {
    delete element.dataset.tooltipSide
  }

  const lowerText = text.toLowerCase()
  const label = element.getAttribute('aria-label')?.trim().toLowerCase()
  const ownText = element.textContent?.trim().toLowerCase()
  const isAlreadyNamed = !!label && label.includes(lowerText)

  if (isAlreadyNamed || lowerText === ownText) {
    element.removeAttribute('aria-description')
  } else {
    element.setAttribute('aria-description', text)
  }

  if (activeElement === element) {
    showTooltip(element)
  }
}

/**
 * Shows the project's daisyUI tooltip for any element, in place of the
 * native `title` attribute. The bubble is one shared `.tooltip` element in
 * the top layer (a manual popover), so overflow containers and open modal
 * dialogs never clip or cover it. It flips to the other side and shifts
 * sideways to stay inside the viewport. Shown on mouse hover and keyboard
 * focus, never on touch, like the CSS-only daisyUI tooltips.
 *
 * Usage: `v-tooltip="'Delete'"`, `v-tooltip:bottom="hint"`.
 */
export const tooltipDirective: Directive<TooltipElement, TooltipValue> = {
  getSSRProps(binding) {
    const text = resolveText(binding.value)

    if (!text) {
      return {}
    }

    return {
      'data-tooltip': text,
      'data-tooltip-side': resolveSide(binding) === 'bottom'
        ? 'bottom'
        : undefined,
    }
  },
  mounted(element, binding) {
    syncAttributes(element, binding)
    attachGlobalListeners()

    function onPointerEnter(event: PointerEvent) {
      if (event.pointerType !== 'mouse') {
        return
      }

      showTooltip(element)
    }

    function onFocus() {
      if (!element.matches(':focus-visible')) {
        return
      }

      showTooltip(element)
    }

    function onLeave() {
      if (activeElement === element) {
        hideTooltip()
      }
    }

    element.addEventListener('pointerenter', onPointerEnter)
    element.addEventListener('pointerleave', onLeave)
    element.addEventListener('pointerdown', onLeave)
    element.addEventListener('focus', onFocus)
    element.addEventListener('blur', onLeave)

    element.__tooltipCleanup = () => {
      element.removeEventListener('pointerenter', onPointerEnter)
      element.removeEventListener('pointerleave', onLeave)
      element.removeEventListener('pointerdown', onLeave)
      element.removeEventListener('focus', onFocus)
      element.removeEventListener('blur', onLeave)
    }
  },
  updated(element, binding) {
    syncAttributes(element, binding)
  },
  beforeUnmount(element) {
    element.__tooltipCleanup?.()
    delete element.__tooltipCleanup

    if (activeElement === element) {
      hideTooltip()
    }
  },
}
