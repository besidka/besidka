import { getResearchJobBesidkaTool } from '~~/server/utils/besidka-tools/tools/get-research-job'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(getResearchJobBesidkaTool),
)
