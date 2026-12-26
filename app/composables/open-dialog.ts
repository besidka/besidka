interface OpenDialogOptions {
  onOpen?: () => void
  onClose?: () => void
}

/**
 * Keeps a native dialog in step with its `open` model.
 *
 * It follows the element as well as the model. A lazy component can start with
 * `open` already true, because the user pressed the button before the code of
 * the window arrived, and at that moment the element does not exist yet.
 */
export function useOpenDialog(
  open: Ref<boolean>,
  dialog: Readonly<Ref<HTMLDialogElement | null>>,
  options: OpenDialogOptions = {},
): void {
  let isShown = false

  watch([open, dialog], ([isOpen, element]) => {
    if (!element || isOpen === isShown) {
      return
    }

    isShown = isOpen

    if (isOpen) {
      options.onOpen?.()
      element.showModal()

      return
    }

    options.onClose?.()
    element.close()
  }, { immediate: true, flush: 'post' })
}
