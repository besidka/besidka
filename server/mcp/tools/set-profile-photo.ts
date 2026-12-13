import { setProfilePhotoBesidkaTool } from '~~/server/utils/besidka-tools/tools/set-profile-photo'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(setProfilePhotoBesidkaTool),
)
