import type { ResearchTraceEntry } from '#shared/types/research.d'
import type { ResearchProgress } from '#shared/types/research-custom.d'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import type { ResearchStepRow } from '~~/server/utils/research/custom/types.d'
import { getResearchProgress } from '~~/server/utils/research/custom/advance'
import { readResearchSteps } from '~~/server/utils/research/custom/steps'

const RECENT_STEPS = 6

export interface CustomResearchLiveView {
  progress: ResearchProgress
  currentStep?: ResearchTraceEntry
  /** What the running steps did last, the newest at the end. */
  recentSteps: ResearchTraceEntry[]
}

function collectRecentSteps(
  steps: readonly ResearchStepRow[],
): ResearchTraceEntry[] {
  const running = steps.filter(step => step.status === 'running')
  const perStep = Math.max(
    Math.floor(RECENT_STEPS / Math.max(running.length, 1)),
    1,
  )

  return running.flatMap(step => (step.trace ?? []).slice(-perStep))
}

/**
 * The state of a running job from its step rows, which are newer than the
 * progress on the job: that one changes only between rounds.
 */
export async function readCustomResearchLiveView(
  db: ReturnType<typeof useDb>,
  row: ResearchJobRow,
): Promise<CustomResearchLiveView> {
  const steps = await readResearchSteps(db, row.id)
  const recentSteps = collectRecentSteps(steps)

  return {
    progress: getResearchProgress(
      steps,
      row.progress?.phase ?? 'planning',
      row.progress?.segmentsPlanned ?? 0,
    ),
    currentStep: recentSteps.at(-1),
    recentSteps,
  }
}
