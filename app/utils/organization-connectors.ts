import type { OrganizationConnectorEventItem } from '#shared/types/organization-connectors.d'
import { findGoogleCatalogTool } from '#shared/utils/google-tool-catalog'
import type { OrganizationConnectorAction } from '#shared/utils/organization-connectors'

type EventText = (event: {
  subject: string
  member: string
  tools: string
}) => string

const EVENT_TEXTS: Record<OrganizationConnectorAction, EventText> = {
  'rule-listed': () => 'Only connectors from the list',
  'rule-open': () => 'Every connector except blocked ones',
  'connector-added': ({ subject }) => `${subject} added`,
  'connector-on': ({ subject }) => `${subject} turned on`,
  'connector-off': ({ subject }) => `${subject} turned off`,
  'connector-deleted': ({ subject }) => `${subject} deleted`,
  'account-saved': ({ subject }) => `${subject}: one account for everyone`,
  'account-replaced': ({ subject }) => `${subject}: key replaced`,
  'account-deleted': ({ subject }) => `${subject}: key deleted`,
  'app-saved': ({ subject }) => `${subject}: your own app added`,
  'app-replaced': ({ subject }) => `${subject}: your own app replaced`,
  'app-deleted': ({ subject }) => `${subject}: your own app deleted`,
  'gateway-saved': ({ subject }) => `${subject}: gateway headers added`,
  'gateway-replaced': ({ subject }) => {
    return `${subject}: gateway headers replaced`
  },
  'gateway-deleted': ({ subject }) => `${subject}: gateway headers deleted`,
  'access-everyone': ({ subject }) => `${subject}: for everyone`,
  'access-chosen': ({ subject }) => `${subject}: for chosen people`,
  'person-added': ({ subject, member }) => `${subject}: ${member} added`,
  'person-removed': ({ subject, member }) => `${subject}: ${member} removed`,
  'tools-allow': ({ subject, tools }) => `${subject}: ${tools} allowed`,
  'tools-ask': ({ subject, tools }) => `${subject}: ${tools} set to always ask`,
  'tools-off': ({ subject, tools }) => `${subject}: ${tools} turned off`,
  'tools-reviewed': ({ subject, tools }) => `${subject}: ${tools} reviewed`,
  'host-blocked': ({ subject }) => `${subject} blocked`,
  'host-unblocked': ({ subject }) => `${subject} unblocked`,
  'request-declined': ({ subject }) => `Request for ${subject} declined`,
  'requests-on': () => 'Requests turned on',
  'requests-off': () => 'Requests turned off',
}

/** One line of the history, such as "Notion: 4 tools reviewed". */
export function describeConnectorEvent(
  event: OrganizationConnectorEventItem,
): string {
  const amount = event.amount ?? 0

  return EVENT_TEXTS[event.action]({
    subject: event.subject ?? 'A connector',
    member: event.memberName ?? 'a deleted account',
    tools: (event.toolName && findGoogleCatalogTool(event.toolName)?.title)
      ?? event.toolName
      ?? `${amount} ${amount === 1 ? 'tool' : 'tools'}`,
  })
}
