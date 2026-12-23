import { useRequestLogger } from '~~/server/utils/logging/request-logger'

interface McpToolCall {
  result?: { isError?: boolean, resultType?: string } | null
  durationMs: number
}

function readOutcome(result: McpToolCall['result']): string {
  if (result?.isError) {
    return 'error'
  }

  return result?.resultType === 'input_required' ? 'question' : 'success'
}

export function buildMcpToolOutcomeFields(call: McpToolCall) {
  return {
    outcome: readOutcome(call.result),
    duration_ms: Math.round(call.durationMs),
  }
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('mcp:tool:called', ({ result, durationMs, event }) => {
    try {
      useRequestLogger(event).set({
        mcp: buildMcpToolOutcomeFields({ result, durationMs }),
      })
    } catch {
      return
    }
  })
})
