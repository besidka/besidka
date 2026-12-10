import { createError } from 'evlog'
import type { ReasoningUIPart, TextUIPart } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { ChatTestScenario } from '#shared/utils/chat-test-errors'
import {
  chatTestErrorIds,
  chatTestScenarios,
} from '#shared/utils/chat-test-errors'
import { getReasoningStepsCount } from '~~/server/utils/chats/test/steps-count'
import {
  buildTestImageAssistantParts,
  buildTestRunCodeImageParts,
  TEST_IMAGE_PROMPT,
  TEST_IMAGE_USAGE,
} from '~~/server/utils/chats/test/image-fixture'
import { TEST_MARKDOWN_USER_MESSAGE } from '~~/server/utils/chats/test/markdown-fixture'
import { TEST_MERMAID_MESSAGE } from '~~/server/utils/chats/test/mermaid-fixture'
import { TEST_CODE_MESSAGE } from '~~/server/utils/chats/test/code-fixture'
import { findLatestTestDocumentPart } from '~~/server/utils/chats/test/document-scenario'
import { TEST_DOCUMENT_REPLY } from '~~/server/utils/chats/test/document-fixture'
import { buildTestReasoningIconsMessages } from '~~/server/utils/chats/test/reasoning-icons-fixture'
import {
  buildTestBesidkaToolApprovalMessages,
  buildTestToolApprovalMessages,
} from '~~/server/utils/chats/test/tool-approval-fixture'
import { DOCUMENT_FORMATS } from '#shared/utils/documents'
import type { DocumentFormat } from '#shared/utils/documents'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'

const shortMessage = 'Test message'
const longMessage = `Here is text with three paragraphs:

The sun dipped below the horizon, painting the sky in hues of fiery orange and soft lavender. A gentle breeze rustled through the leaves of the ancient oak tree, its branches reaching like gnarled fingers towards the twilight. The scent of damp earth and blooming jasmine filled the air, creating a tranquil atmosphere that invited reflection. As the first stars began to twinkle, a sense of quiet peace settled over the landscape, a perfect prelude to the approaching night.

Across the meadow, a small cottage stood bathed in the fading light. Smoke curled lazily from its chimney, a sign of warmth and life within. Inside, a family was gathering for supper, their laughter and conversation weaving a tapestry of everyday joy. The simple act of sharing a meal, surrounded by loved ones, held a profound beauty that transcended material possessions. It was in these moments of connection that true contentment could be found.`

function getMessageText(
  role: string,
  scenario: ChatTestScenario,
  fallbackText: string,
): string {
  if (role === 'assistant' && scenario === 'mermaid') {
    return TEST_MERMAID_MESSAGE
  }

  if (role === 'assistant' && scenario === 'code') {
    return TEST_CODE_MESSAGE
  }

  if (role === 'user' && scenario === 'markdown') {
    return TEST_MARKDOWN_USER_MESSAGE
  }

  return fallbackText
}

async function findOwnLatestDocumentPart(format: DocumentFormat) {
  const session = await useUserSession()

  if (!session) {
    return null
  }

  return await findLatestTestDocumentPart(
    useDb(),
    parseInt(String(session.user.id)),
    format,
  )
}

export default defineEventHandler(async (event) => {
  const isCiEnvironment: boolean = process.env.CI === 'true'
  const isTestChatEndpointEnabled: boolean = import.meta.dev || isCiEnvironment

  if (!isTestChatEndpointEnabled) {
    throw createError({
      message: 'Not found',
      status: 404,
    })
  }

  const query = await getValidatedQuery(event, z.object({
    scenario: z
      .enum(chatTestScenarios)
      .default('short'),
    messages: z.string().regex(/^\d+$/).default('1').transform(Number),
    effort: z.enum(['off', 'low', 'medium', 'high']).default('medium'),
    error: z.enum(chatTestErrorIds).optional(),
    format: z.enum(DOCUMENT_FORMATS).default('docx'),
  }).safeParse)

  if (query.error) {
    throw createError({
      message: 'Invalid request query',
      status: 400,
      why: query.error.message,
    })
  }

  const { scenario, messages, effort, error } = query.data
  const effectiveScenario = scenario === 'reasoning' && effort === 'off'
    ? 'short'
    : scenario
  const text = effectiveScenario === 'long'
    ? longMessage
    : shortMessage
  const documentPart = effectiveScenario === 'document'
    ? await findOwnLatestDocumentPart(query.data.format)
    : null
  const reasoningStepsCount = getReasoningStepsCount(effort)
  const reasoningLevel: ReasoningLevel = effectiveScenario === 'reasoning'
    ? effort
    : 'off'
  const scenarioKey = effectiveScenario === 'reasoning'
    ? `${effectiveScenario}-${effort}`
    : effectiveScenario
  const testKey = error
    ? `${scenarioKey}-error-${error}`
    : scenarioKey

  if (effectiveScenario === 'besidka-tool-approval') {
    return {
      id: `test-chat-${testKey}`,
      slug: `test-chat-${testKey}`,
      title: `Test Chat - ${testKey}`,
      messages: buildTestBesidkaToolApprovalMessages(scenarioKey),
    }
  }

  if (
    effectiveScenario === 'tool-approval'
    || effectiveScenario === 'tool-approvals'
  ) {
    return {
      id: `test-chat-${testKey}`,
      slug: `test-chat-${testKey}`,
      title: `Test Chat - ${testKey}`,
      messages: buildTestToolApprovalMessages(
        scenarioKey,
        effectiveScenario === 'tool-approvals' ? 2 : 1,
      ),
    }
  }

  if (effectiveScenario === 'reasoning-icons') {
    return {
      id: `test-chat-${testKey}`,
      slug: `test-chat-${testKey}`,
      title: `Test Chat - ${testKey}`,
      messages: buildTestReasoningIconsMessages(scenarioKey),
    }
  }

  return {
    id: `test-chat-${testKey}`,
    slug: `test-chat-${testKey}`,
    title: `Test Chat - ${testKey}`,
    messages: Array.from({ length: messages }, (_, index) => {
      const role = index % 2 === 0 ? 'user' : 'assistant'
      const id = `test-chat-${scenarioKey}-message-${index + 1}`

      if (effectiveScenario === 'image' && role === 'assistant') {
        return {
          id,
          role,
          parts: buildTestImageAssistantParts(`${id}-source-1`),
          tools: [],
          reasoning: 'off' as ReasoningLevel,
          usage: TEST_IMAGE_USAGE,
          createdAt: new Date().toISOString(),
        }
      }

      if (effectiveScenario === 'run-code-images' && role === 'assistant') {
        return {
          id,
          role,
          parts: buildTestRunCodeImageParts(`${id}-run-code`),
          tools: [],
          reasoning: 'off' as ReasoningLevel,
        }
      }

      if (effectiveScenario === 'document' && role === 'assistant') {
        return {
          id,
          role,
          parts: [
            ...(documentPart ? [documentPart] : []),
            { type: 'text', text: TEST_DOCUMENT_REPLY } as TextUIPart,
          ],
          tools: [],
          reasoning: 'off' as ReasoningLevel,
        }
      }

      if (effectiveScenario === 'image') {
        return {
          id,
          role,
          parts: [{ type: 'text', text: TEST_IMAGE_PROMPT } as TextUIPart],
          tools: [],
          reasoning: 'off' as ReasoningLevel,
        }
      }

      return {
        id,
        role,
        parts: [
          ...(role === 'assistant' && effectiveScenario === 'reasoning'
            ? Array.from({ length: reasoningStepsCount }, (_, stepIndex) => ({
              type: 'reasoning',
              text: `**Step ${stepIndex + 1}**\n\nThis is the reasoning for step ${stepIndex + 1}. It provides insights and explanations related to the user's message, helping to break down complex ideas into more digestible parts.`,
              state: 'done',
            })) as ReasoningUIPart[]
            : []),
          {
            type: 'text',
            text: getMessageText(role, effectiveScenario, text),
          } as TextUIPart,
        ],
        tools: [],
        reasoning: reasoningLevel,
      }
    }),
  }
})
