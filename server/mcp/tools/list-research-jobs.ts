import { listResearchJobsBesidkaTool } from '~~/server/utils/besidka-tools/tools/list-research-jobs'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(listResearchJobsBesidkaTool),
)
