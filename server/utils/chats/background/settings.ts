import type { BackgroundTaskSettings } from '#shared/types/background-tasks.d'
import {
  resolveBackgroundTaskSettings,
} from '#shared/utils/background-tasks'

export async function readBackgroundTaskSettings(
  db: ReturnType<typeof useDb>,
  userId: number,
): Promise<BackgroundTaskSettings> {
  const settings = await db.query.userSettings.findFirst({
    where: { userId },
    columns: { backgroundTasks: true },
  })

  return resolveBackgroundTaskSettings(settings?.backgroundTasks)
}
