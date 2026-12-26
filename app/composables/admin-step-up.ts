import { parseError } from 'evlog'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'

const waiting: Array<(isConfirmed: boolean) => void> = []

export function useAdminStepUpOpen() {
  return useState<boolean>('admin-step-up-open', () => false)
}

/**
 * Asks the admin for an authenticator code. Resolves to true once the server
 * accepted it. Requests made while the dialog is open share its answer.
 */
export function requestAdminStepUp(): Promise<boolean> {
  const isOpen = useAdminStepUpOpen()

  return new Promise((resolve) => {
    waiting.push(resolve)
    isOpen.value = true
  })
}

export function resolveAdminStepUp(isConfirmed: boolean): void {
  useAdminStepUpOpen().value = false

  for (const resolve of waiting.splice(0)) {
    resolve(isConfirmed)
  }
}

/**
 * Runs an admin change. When the server wants a fresh authenticator code, it
 * asks for one and runs the change once more, so nothing typed is lost.
 */
export async function withAdminStepUp<Result>(
  change: () => Promise<Result>,
): Promise<Result> {
  try {
    return await change()
  } catch (exception) {
    if (parseError(exception).code !== ADMIN_STEP_UP_REQUIRED) {
      throw exception
    }
  }

  const isConfirmed = await requestAdminStepUp()

  if (!isConfirmed) {
    throw new Error('Nothing was changed, because no code was confirmed')
  }

  return await change()
}
