export type QuickSettingsSection = 'steps' | 'image-uploads'
  | 'voice-input'

interface QuickSettingsOpenOptions {
  section?: QuickSettingsSection | null
  returnFocusTo?: HTMLElement | null
}

let returnFocusTarget: HTMLElement | null = null

/**
 * The Quick settings modal: the user's rarely changed chat settings (Steps
 * display, image uploads), moved out of the chat "+" menu so that menu stays
 * short and keeps Add last (BES-530). `open` takes the element that gets
 * focus back on close, because the menu that opened the modal is already
 * closed by then and the dialog would otherwise return focus to the body.
 */
export function useQuickSettingsModal() {
  const isOpen = useState<boolean>('quick-settings:is-open', () => false)
  const section = useState<QuickSettingsSection | null>(
    'quick-settings:section',
    () => null,
  )

  function open(options: QuickSettingsOpenOptions = {}) {
    returnFocusTarget = options.returnFocusTo ?? null
    section.value = options.section ?? null
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  function takeReturnFocusTarget(): HTMLElement | null {
    const target = returnFocusTarget

    returnFocusTarget = null

    return target
  }

  return {
    isOpen,
    section,
    open,
    close,
    takeReturnFocusTarget,
  }
}
