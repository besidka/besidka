import type { ToolSet } from 'ai'
import {
  canOfferGoogleTools,
  googleToolWithholdsRunCode,
  isGoogleToolName,
} from '#shared/utils/google-tool-approvals'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import { CODE_EXECUTION_TOOL_NAME } from '#shared/utils/code-execution'
import { getGoogleToolsUnavailableReason } from '#shared/utils/google-tools-availability'
import type { GoogleToolsUnavailableReason } from '#shared/utils/google-tools-availability'
import { isGoogleToolsWithheldReason } from '#shared/utils/google-tools-withheld'
import type { GoogleToolsWithheldReason } from '#shared/utils/google-tools-withheld'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { GoogleByoFeatureState } from '~~/server/utils/google/byo-access'
import { createGoogleToolCallLog } from '~~/server/utils/google/tool-call-log'
import type { GoogleToolCallLog } from '~~/server/utils/google/tool-call-log'
import {
  buildGoogleSendToolCandidates,
  noGoogleSendTools,
} from '~~/server/utils/tool-approval/google-send-candidates'
import type { GoogleSendTools } from '~~/server/utils/tool-approval/google-send-candidates'
import type { SpaceId } from '~~/server/utils/spaces/filters'

export type { GoogleSendTools }

/**
 * The Google tools a send could register and whether its gateway call
 * carries the Google safeguards, decided together so they cannot drift: a
 * gateway call gets the safeguards exactly when the chat already holds
 * Google data, and on a gateway only such a chat has candidates at all
 * (a Drive file attached through the Picker flags it), so a Google tool is
 * never registered on a gateway call that does not carry the safeguards,
 * and an ordinary gateway chat sends the request options it always did.
 * Direct providers are unchanged: candidates for any connected user, no
 * gateway options.
 */
export interface GoogleSendPlan {
  candidates: GoogleSendTools
  gatewaySafeguards: boolean
  callLog: GoogleToolCallLog
}

function hasGoogleSendTools(google: GoogleSendTools): boolean {
  return Object.keys(google.tools).length > 0
    || [...google.entries.values()].some((entry) => {
      return entry.permissionMode !== 'blocked'
    })
}

function blockedGoogleEntriesOnly(google: GoogleSendTools): GoogleSendTools {
  return {
    tools: {},
    entries: new Map([...google.entries].filter(([, entry]) => {
      return entry.permissionMode === 'blocked'
    })),
    permissionModes: google.permissionModes ?? new Map(),
  }
}

/**
 * The candidates without every Google tool whose result keeps Run code off
 * (`googleToolWithholdsRunCode`): the writes that return nothing,
 * `drive_list_picked` and `drive_read_file` stay. A withheld tool keeps no
 * entry, except a Blocked one (`blockedGoogleEntriesOnly`), so a replayed
 * approval of it is denied instead of running a tool the send does not
 * declare.
 */
function withoutRunCodeReads(google: GoogleSendTools): GoogleSendTools {
  return {
    tools: Object.fromEntries(Object.entries(google.tools).filter(([name]) => {
      return !googleToolWithholdsRunCode(name)
    })),
    entries: new Map([...google.entries].filter(([name, entry]) => {
      return entry.permissionMode === 'blocked'
        || !googleToolWithholdsRunCode(name)
    })),
    permissionModes: google.permissionModes ?? new Map(),
  }
}

/**
 * Plans the Google part of one send before the provider or gateway is
 * built. No candidate unless tool approvals are active
 * (`canOfferGoogleTools`: without them no approval, cleared-call guard or
 * references-only rule would run) and `google.drive` or `google.byo` is
 * active (`google.gmail` adds the Gmail tools, `google.calendar` the Calendar
 * tools, `google.docs-edit` the in-place Google Docs tools). In a chat of an
 * organization its own Google client decides instead of those features.
 */
export async function planGoogleSendTools(input: {
  toolApprovalsActive: boolean
  googleDriveActive: boolean
  googleByoActive?: boolean
  googleGmailActive?: boolean
  googleCalendarActive?: boolean
  googleDocsEditActive?: boolean
  servicesOff?: readonly GoogleService[]
  userId: number
  organizationId: SpaceId
  chatPublicId: string
  gatewayId: string | undefined
  holdsGoogleData: boolean
  priorGoogleCalls?: number
  priorParts?: readonly unknown[]
  featureState?: GoogleByoFeatureState
  logger: LoggerLike
}): Promise<GoogleSendPlan> {
  const callLog = createGoogleToolCallLog(input.logger)
  const hasGoogleFlag = input.organizationId !== null
    || input.googleDriveActive
    || input.googleByoActive === true
  const mayHaveCandidates = canOfferGoogleTools(input)
    && hasGoogleFlag
    && (!input.gatewayId || input.holdsGoogleData)
  const candidates = mayHaveCandidates
    ? await buildGoogleSendToolCandidates({
      userId: input.userId,
      organizationId: input.organizationId,
      chatPublicId: input.chatPublicId,
      priorCalls: input.priorGoogleCalls ?? 0,
      driveActive: input.googleDriveActive,
      byoActive: input.googleByoActive === true,
      gmailActive: input.googleGmailActive === true,
      calendarActive: input.googleCalendarActive === true,
      docsEditActive: input.googleDocsEditActive === true,
      ...(input.servicesOff ? { servicesOff: input.servicesOff } : {}),
      ...(input.featureState ? { featureState: input.featureState } : {}),
      ...(input.priorParts ? { priorParts: input.priorParts } : {}),
      callLog,
      logger: input.logger,
    })
    : noGoogleSendTools()

  if (
    !mayHaveCandidates
    && input.gatewayId
    && !input.holdsGoogleData
    && canOfferGoogleTools(input)
    && hasGoogleFlag
  ) {
    input.logger.set({
      attributes: { googleDataGuard: { googleTools: 'gateway-no-google-data' } },
    })
  }

  return {
    candidates,
    gatewaySafeguards: !!input.gatewayId && input.holdsGoogleData,
    callLog,
  }
}

/**
 * Whether the send declares a provider-run tool that cannot be removed
 * between its steps, so a Drive read in the same send could be followed by
 * a search or a code run that no approval stops: direct Anthropic with any
 * provider tool declared (that route keeps every declaration, because
 * Anthropic rejects tool history without them). Qwen is not covered: it may
 * not receive Google data at all. In a flagged chat the send withholds
 * search before its first step, so there only Run code can be left, and
 * only while no Google tool returned content in the chat.
 */
export function hasUnremovableProviderTool(input: {
  isAnthropicRoute: boolean
  tools: ToolSet | undefined
}): boolean {
  return input.isAnthropicRoute
    && Object.values(input.tools ?? {}).some((declared) => {
      return (declared as { type?: unknown } | null)?.type === 'provider'
    })
}

/**
 * Whether the send declares the provider's Run code tool
 * (`CODE_EXECUTION_TOOL_NAME` as a provider tool), as opposed to any other
 * provider tool such as web search.
 */
export function declaresRunCode(tools: ToolSet | undefined): boolean {
  const declared = tools?.[CODE_EXECUTION_TOOL_NAME] as
    | { type?: unknown }
    | undefined

  return declared?.type === 'provider'
}

/**
 * What `getGoogleSendTools` decided: the tools to register and, when there
 * were candidates but none is offered for a reason the user can act on, the
 * reason code the chat shows. No reason for a user without candidates and
 * none for a model without tool calling.
 */
export interface GoogleSendToolsDecision extends GoogleSendTools {
  withheldReason: GoogleToolsWithheldReason | null
}

function withheld(
  reason: GoogleToolsWithheldReason | null,
): GoogleSendToolsDecision {
  return { ...noGoogleSendTools(), withheldReason: reason }
}

const WITHHELD_LOG_LABELS: Record<GoogleToolsUnavailableReason, string> = {
  tool_calling_off: 'tool-calling-off',
  provider_tool_not_removable: 'provider-tools-declared',
  model_may_not_receive_google_data: 'recipient-refused',
  gateway_needs_google_data: 'gateway-no-google-data',
  voice_may_not_receive_google_data: 'voice-recipient-refused',
}

function withheldFor(
  reason: GoogleToolsUnavailableReason,
  logger: LoggerLike,
): GoogleSendToolsDecision {
  logger.set({
    attributes: {
      googleDataGuard: { googleTools: WITHHELD_LOG_LABELS[reason] },
    },
  })

  return withheld(isGoogleToolsWithheldReason(reason) ? reason : null)
}

/**
 * The Google tools the send registers: the plan's candidates, and none when
 * the send's model may not receive Google data (`mayReceiveGoogleData`, the
 * data guard, whose gateway condition is the plan's `gatewaySafeguards`),
 * because a Google result would reach that model in the next step of the
 * same send. The guard (and its keys read) runs only when there is a
 * candidate. When candidates exist and the send withholds them for the
 * unremovable provider tool or the recipient, the decision carries the
 * reason code (`withheldReason`) so the chat can say why. In a chat that
 * holds Google data, when the send declares Run code on direct Anthropic
 * (`runCodeDeclared`), which a Google read cannot take out of the later
 * steps, only the Google tools whose result keeps Run code on are offered
 * (`withoutRunCodeReads`). No withheld reason fits that case (the
 * `provider_tool_not_removable` text asks for a Google file the chat already
 * holds), so it is logged only. Another provider tool (web search) does not
 * narrow the tools: in a flagged chat the send withholds search before its
 * first step.
 */
export async function getGoogleSendTools(input: {
  plan: GoogleSendPlan
  mayReceiveGoogleData: () => Promise<boolean>
  holdsGoogleData?: boolean
  providerToolsStayCallable?: boolean
  runCodeDeclared?: boolean
  toolCallingAllowed?: boolean
  logger: LoggerLike
}): Promise<GoogleSendToolsDecision> {
  if (!hasGoogleSendTools(input.plan.candidates)) {
    return {
      ...blockedGoogleEntriesOnly(input.plan.candidates),
      withheldReason: null,
    }
  }

  const facts = {
    toolCalling: input.toolCallingAllowed !== false,
    gateway: false,
    holdsGoogleData: input.holdsGoogleData === true,
    providerToolsStayCallable: input.providerToolsStayCallable === true,
  }
  const reasonBeforeRecipient = getGoogleToolsUnavailableReason({
    ...facts,
    recipientAllowed: true,
  })

  if (reasonBeforeRecipient) {
    return withheldFor(reasonBeforeRecipient, input.logger)
  }

  const recipientAllowed = await input.mayReceiveGoogleData()
  const reason = getGoogleToolsUnavailableReason({
    ...facts,
    recipientAllowed,
  })

  if (reason) {
    return withheldFor(reason, input.logger)
  }

  if (
    facts.providerToolsStayCallable
    && facts.holdsGoogleData
    && input.runCodeDeclared === true
  ) {
    const offered = withoutRunCodeReads(input.plan.candidates)

    if (
      Object.keys(offered.tools).length
      < Object.keys(input.plan.candidates.tools).length
    ) {
      input.logger.set({
        attributes: {
          googleDataGuard: { googleTools: 'run-code-reads-withheld' },
        },
      })
    }

    return { ...offered, withheldReason: null }
  }

  return { ...input.plan.candidates, withheldReason: null }
}

/**
 * The send's tools with every `google__` tool (any letter case) removed,
 * then the tools `getGoogleSendTools` returned added back: a Google tool
 * reaches the model only through that function, never from another tool
 * source.
 */
export function withGoogleSendTools(
  tools: ToolSet | undefined,
  google: GoogleSendTools,
): ToolSet | undefined {
  const withoutGoogle = Object.fromEntries(
    Object.entries(tools ?? {}).filter(([toolName]) => {
      return !isGoogleToolName(toolName)
    }),
  )
  const merged = { ...withoutGoogle, ...google.tools }

  return tools === undefined && Object.keys(merged).length === 0
    ? tools
    : merged
}
