import ChatToolPermissions from '~/components/Profile/ChatTools/Permissions.vue'
import {
  CHAT_TOOL_PERMISSIONS_PANEL_KEY,
  CHAT_TOOL_PERMISSIONS_TITLE,
} from '~/utils/chat-tool-permissions'

/**
 * Opens the Chat tool permissions view in the shared side panel, from any
 * page: one place for the built-in tools (memory, Run code) that links to
 * the Besidka tools and the connectors (BES-537). Call it from client code
 * only, like every side panel view.
 */
export function useChatToolPermissionsPanel() {
  const sidePanel = useSidePanel()

  function open() {
    sidePanel.open({
      viewKey: CHAT_TOOL_PERMISSIONS_PANEL_KEY,
      title: CHAT_TOOL_PERMISSIONS_TITLE,
      component: ChatToolPermissions,
    })
  }

  return { open }
}
