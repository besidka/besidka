import { importSkillBesidkaTool } from '~~/server/utils/besidka-tools/tools/import-skill'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(importSkillBesidkaTool),
)
