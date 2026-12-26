import type { LoggerLike } from '~~/server/utils/files/logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { resolveServerLogger } from '~~/server/utils/files/logger'

const LOGO_PREFIX = 'organization-logos'

export function getOrganizationLogoKey(
  organizationId: number,
  name: string,
): string {
  return `${LOGO_PREFIX}/${organizationId}/${name}`
}

/** Never fails: an object that stays is out of reach once no row names it. */
export async function deleteLogoObjects(
  keys: string[],
  logger: LoggerLike,
): Promise<void> {
  try {
    await useFileStorage().delete(keys)
  } catch (exception) {
    logger.set({
      attributes: {
        organizationLogo: { deleteError: exceptionMessage(exception) },
      },
    })
  }
}

/**
 * Deletes the whole folder of an organization that is gone, with any object
 * that an earlier change could not delete.
 */
export async function deleteOrganizationLogos(
  organizationId: number,
): Promise<void> {
  const logger = resolveServerLogger()

  try {
    const { objects } = await useFileStorage().list({
      prefix: `${LOGO_PREFIX}/${organizationId}/`,
    })

    if (objects.length > 0) {
      await deleteLogoObjects(objects.map(({ key }) => key), logger)
    }
  } catch (exception) {
    logger.set({
      attributes: {
        organizationLogo: { listError: exceptionMessage(exception) },
      },
    })
  }
}
