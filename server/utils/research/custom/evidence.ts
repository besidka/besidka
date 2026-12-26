import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import type {
  ResearchNotes,
  ResearchPlan,
  ResearchReport,
} from '~~/server/utils/research/custom/types.d'
import {
  RESEARCH_PLAN_STEP,
} from '~~/server/utils/research/custom/step-names'

export const RESEARCH_EVIDENCE_PREFIX = 'research/'

const DELETE_BATCH = 1000

export interface ResearchEvidenceStore {
  writeBrief: (brief: string) => Promise<void>
  readBrief: () => Promise<string | null>
  writeChatContext: (chatContext: string) => Promise<void>
  readChatContext: () => Promise<string | null>
  writePlan: (plan: ResearchPlan) => Promise<void>
  readPlan: () => Promise<ResearchPlan | null>
  writeNotes: (step: string, notes: ResearchNotes) => Promise<void>
  readNotes: (step: string) => Promise<ResearchNotes | null>
  writeReport: (step: string, report: ResearchReport) => Promise<void>
  readReport: (step: string) => Promise<ResearchReport | null>
  writeFailure: (step: string, error: ChatErrorPayload) => Promise<void>
  readFailure: (step: string) => Promise<ChatErrorPayload | null>
  /** Deletes what one step wrote, for a step that ended after its run. */
  removeStep: (step: string) => Promise<void>
  clear: () => Promise<void>
}

export type ResearchEvidenceBucket = Pick<
  ReturnType<typeof useFileStorage>,
  'get' | 'put' | 'list' | 'delete'
>

export function getResearchEvidencePrefix(jobId: string): string {
  return `${RESEARCH_EVIDENCE_PREFIX}${jobId}/`
}

/**
 * What the steps of one run hand to each other, in R2 because it can be far
 * larger than a database row. Everything here lives only as long as the run:
 * page extracts must not outlive it. After the run only the report and the
 * list of its links stay, in the chat.
 */
export function createResearchEvidenceStore(
  jobId: string,
  bucket: ResearchEvidenceBucket,
): ResearchEvidenceStore {
  const prefix = getResearchEvidencePrefix(jobId)

  async function write(name: string, value: unknown): Promise<void> {
    await bucket.put(`${prefix}${name}.json`, JSON.stringify(value), {
      httpMetadata: { contentType: 'application/json' },
    })
  }

  async function read<Value>(name: string): Promise<Value | null> {
    const object = await bucket.get(`${prefix}${name}.json`)

    return object ? await object.json<Value>() : null
  }

  return {
    writeBrief: brief => write('brief', brief),
    readBrief: () => read<string>('brief'),
    writeChatContext: chatContext => write('chat', chatContext),
    readChatContext: () => read<string>('chat'),
    writePlan: plan => write('plan', plan),
    readPlan: () => read<ResearchPlan>('plan'),
    writeNotes: (step, notes) => write(`notes/${step}`, notes),
    readNotes: step => read<ResearchNotes>(`notes/${step}`),
    writeReport: (step, report) => write(`reports/${step}`, report),
    readReport: step => read<ResearchReport>(`reports/${step}`),
    writeFailure: (step, error) => write(`failures/${step}`, error),
    readFailure: step => read<ChatErrorPayload>(`failures/${step}`),
    removeStep: async (step) => {
      await bucket.delete([
        ...(step === RESEARCH_PLAN_STEP ? ['plan'] : []),
        `notes/${step}`,
        `reports/${step}`,
        `failures/${step}`,
      ].map(name => `${prefix}${name}.json`))
    },
    clear: async () => {
      let isDone = false

      while (!isDone) {
        const page = await bucket.list({ prefix, limit: DELETE_BATCH })

        if (page.objects.length > 0) {
          await bucket.delete(page.objects.map(object => object.key))
        }

        isDone = !page.truncated
      }
    },
  }
}
