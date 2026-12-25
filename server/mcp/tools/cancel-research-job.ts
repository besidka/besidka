import { cancelResearchJobBesidkaTool } from '~~/server/utils/besidka-tools/tools/cancel-research-job'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(cancelResearchJobBesidkaTool),
)
