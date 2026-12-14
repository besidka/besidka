import { deleteProfilePhotoBesidkaTool } from '~~/server/utils/besidka-tools/tools/delete-profile-photo'
import { toMcpToolDefinition } from '~~/server/utils/besidka-tools/mcp-adapter'

export default defineMcpTool(
  toMcpToolDefinition(deleteProfilePhotoBesidkaTool),
)
