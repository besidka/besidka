import { sendFeedbackBesidkaTool } from '~~/server/utils/besidka-tools/tools/send-feedback'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(sendFeedbackBesidkaTool),
)
