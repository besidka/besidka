import * as schema from '~~/server/db/schema'
import type { BackgroundRunView } from './background-tasks.d'
import type { ResearchJobView } from './research.d'

export type Message = typeof schema.messages.$inferSelect

export type Chat = typeof schema.chats.$inferSelect & {
  messages: Message[]
  activeResearchJob?: ResearchJobView | null
  backgroundRun?: BackgroundRunView | null
  holdsGoogleData?: boolean
  voiceChatCost?: number
}

export type Tools = Message['tools']
