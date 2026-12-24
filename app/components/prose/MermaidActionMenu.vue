<template>
  <div class="contents">
    <details
      ref="dropdownRef"
      class="js-mermaid-action-menu dropdown dropdown-end group relative z-20 open:z-40"
      :class="isFlippedUp ? 'dropdown-top' : 'dropdown-bottom'"
      @toggle="onToggle"
      @click="onDetailsClick"
    >
      <UiButton
        tag="summary"
        mode="default"
        ghost
        :icon-name="isCopied ? 'lucide:check' : icon"
        :icon-size="14"
        size="xs"
        :text="isCopied ? 'Copied!' : label"
        icon-only-phone
        :disabled="isTriggerDisabled"
        :aria-expanded="isOpen"
        :aria-disabled="isTriggerDisabled ? 'true' : undefined"
        :data-testid="testId"
      />
      <div
        class="dropdown-content z-50 w-44"
        :class="isFlippedUp ? 'pb-2' : 'pt-2'"
      >
        <div class="rounded-box bg-base-100 shadow-lg">
          <ul
            tabindex="0"
            class="menu menu-sm menu-touch rounded-box w-44 p-1"
          >
            <li v-for="item in visibleActions" :key="item.action">
              <button
                type="button"
                :disabled="isItemDisabled(item)"
                :data-testid="`mermaid-export-${item.action}`"
                @click="onAction(item.action)"
              >
                <Icon :name="item.icon" size="14" />
                {{ item.label }}
              </button>
            </li>
          </ul>
        </div>
      </div>
    </details>
    <span
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="mermaid-menu-status"
    >
      {{ announcement }}
    </span>
  </div>
</template>

<script setup lang="ts">
import {
  IMAGE_COPY_ACTION,
  isImageClipboardSupported,
} from '@besidka/artifacts-protocol/diagram-menus'
import type {
  DiagramExportAction,
  DiagramExportOutcome,
  DiagramMenuAction,
  DiagramMenuInput,
} from '~/types/diagram-export.d'

const props = withDefaults(
  defineProps<{
    label: string
    icon: string
    testId: string
    actions: DiagramMenuAction[]
    input: DiagramMenuInput
    /**
     * For a menu inside a chat message. The message clips what sticks out
     * above it, and the page scrolls to a list that opens below.
     */
    isAlwaysDown?: boolean
  }>(),
  {
    isAlwaysDown: false,
  },
)

const FAILURE_MESSAGE: string = 'Couldn\'t export diagram'
const COPIED_MESSAGE: string = 'Copied'
const FEEDBACK_MS: number = 2000
const COPY_ACTION_PREFIX: string = 'copy-'

const { runExportAction } = useDiagramExport()

const dropdownRef = useTemplateRef<HTMLDetailsElement>('dropdownRef')
const isCopied = shallowRef<boolean>(false)
const isOpen = shallowRef<boolean>(false)
const canCopyImage = shallowRef<boolean>(false)
const announcement = shallowRef<string>('')

let feedbackTimer: ReturnType<typeof setTimeout> | null = null

const visibleActions = computed<DiagramMenuAction[]>(() => {
  return props.actions.filter((item) => {
    return item.action !== IMAGE_COPY_ACTION || canCopyImage.value
  })
})

function isItemDisabled(item: DiagramMenuAction): boolean {
  return item.needsSvg && !props.input.svg
}

const isTriggerDisabled = computed<boolean>(() => {
  return visibleActions.value.every(isItemDisabled)
})

onMounted(() => {
  canCopyImage.value = isImageClipboardSupported()
})

const { isFlippedUp, updatePlacement } = useDropdownPlacement(dropdownRef)

useDropdownKeyboard(dropdownRef)

onClickOutside(dropdownRef, () => {
  if (dropdownRef.value?.open) {
    closeDropdown()
  }
})

watch(isTriggerDisabled, (isDisabled) => {
  if (isDisabled) {
    closeDropdown()
  }
})

onBeforeUnmount(() => {
  if (feedbackTimer) {
    clearTimeout(feedbackTimer)
  }
})

function closeDropdown() {
  if (dropdownRef.value) {
    dropdownRef.value.open = false
  }

  isOpen.value = false
}

function focusTrigger() {
  dropdownRef.value?.querySelector<HTMLElement>('summary')?.focus()
}

function onToggle() {
  const currentMenu = dropdownRef.value

  isOpen.value = !!currentMenu?.open

  if (!currentMenu?.open) {
    return
  }

  if (!props.isAlwaysDown) {
    updatePlacement()
  }

  const openMenus = document.querySelectorAll<HTMLDetailsElement>(
    'details.js-mermaid-action-menu[open]',
  )

  openMenus.forEach((menu) => {
    if (menu !== currentMenu) {
      menu.open = false
    }
  })
}

function onDetailsClick(event: MouseEvent) {
  const isTriggerClick = event.target instanceof Element
    && !!event.target.closest('summary')

  if (isTriggerClick && isTriggerDisabled.value) {
    event.preventDefault()
  }
}

function announce(message: string) {
  announcement.value = message

  if (feedbackTimer) {
    clearTimeout(feedbackTimer)
  }

  feedbackTimer = setTimeout(() => {
    isCopied.value = false
    announcement.value = ''
    feedbackTimer = null
  }, FEEDBACK_MS)
}

function showCopiedFeedback() {
  isCopied.value = true
  announce(COPIED_MESSAGE)
}

function reportFailure() {
  useErrorMessage(FAILURE_MESSAGE)
  announce(FAILURE_MESSAGE)
}

async function reportOutcome(
  action: DiagramExportAction,
  outcome: DiagramExportOutcome | Promise<DiagramExportOutcome>,
) {
  const result = await outcome

  if (result === 'reported') {
    return
  }

  if (!result) {
    reportFailure()

    return
  }

  if (action.startsWith(COPY_ACTION_PREFIX)) {
    showCopiedFeedback()
  }
}

function onAction(action: DiagramExportAction) {
  const themeElement = props.input.themeElement()
  const item = visibleActions.value.find((candidate) => {
    return candidate.action === action
  })

  if (!item || isItemDisabled(item) || !themeElement) {
    closeDropdown()
    focusTrigger()
    reportFailure()

    return
  }

  const outcome = runExportAction(action, {
    source: props.input.source,
    svg: props.input.svg,
    themeElement,
  })

  closeDropdown()
  focusTrigger()
  reportOutcome(action, outcome)
}
</script>
