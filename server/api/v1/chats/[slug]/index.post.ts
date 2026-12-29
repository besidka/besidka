import { withGatewayPrice } from '~~/server/utils/organizations/model-price'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import type {
  LanguageModel,
  UIMessage,
  UIMessageChunk,
  LanguageModelUsage,
  ModelMessage,
  ToolSet,
  UIMessageStreamWriter,
  StopCondition,
} from 'ai'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { GatewayProvider } from '@ai-sdk/gateway'
import type { RequestEvent } from 'nuxt/server'
import type {
  ChatErrorCode,
  ChatErrorPayload,
} from '#shared/types/chat-errors.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type {
  Model,
  ModelTool,
  Provider,
  SupportedProviderId,
} from '#shared/types/providers.d'
import type {
  GatewayId,
  GatewayModel,
  SentReasoningEffort,
} from '#shared/types/gateways.d'
import type {
  ImageGenerationAspectRatio,
  ImageGenerationProvider,
} from '#shared/types/image-generation.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
  KnowledgeNoticeData,
  OmittedContextFilesData,
} from '#shared/types/model-context.d'
import type {
  KnowledgeDecisionMode,
  KnowledgeTokenFamily,
} from '#shared/types/project-knowledge.d'
import {
  computeKnowledgeBudget,
  computeReservedOutputTokens,
  countKnowledgeChars,
  estimateKnowledgeTextTokens,
  measuredHistoryTokens,
  resolveKnowledgeTokenFamily,
} from '#shared/utils/project-knowledge-budget'
import {
  KNOWLEDGE_BUDGET,
  KNOWLEDGE_LIMITS,
} from '#shared/utils/project-knowledge-policy'
import { isPersistedMessageRole } from '#shared/utils/chat-message-role'
import {
  isExternalWebSearchTool,
  isWebSearchTool,
} from '#shared/utils/message-metadata'
import {
  getPersistedEmptyAnswerFailureText,
  isPersistedEmptyAnswerFailureText,
  isPersistedOversizedResponseFailureText,
} from '#shared/utils/chat-failure-text'
import { gatewayIds } from '#shared/utils/gateways'
import {
  isGatewayReasoningSupported,
  isGatewayToolAllowed,
} from '#shared/utils/gateway-capabilities'
import { estimateGatewayMessageCost } from '#shared/utils/gateway-pricing'
import {
  getGatewayReasoningControlState,
  getReasoningControlState,
  getReplayReasoningControlState,
  shouldSendReasoning,
} from '#shared/utils/reasoning'
import {
  limitReasoningLevel,
  withoutOffTools,
} from '#shared/utils/tool-switches'
import {
  NO_OFF_OFFER_TOOLS,
  withOffOfferReasoning,
} from '#shared/utils/site-offer-tools'
import { refuseOffTools } from '~~/server/utils/chats/refused-tools'
import { resolveReasoningLevelForModel } from '~~/server/utils/providers/reasoning'
import type { FormattedTools } from '~~/server/types/tools.d'
import { BACKGROUND_TASKS_FEATURE_KEY } from '#shared/utils/background-tasks'
import type { SearchRates, SearchUsage } from '~~/server/utils/ai/search-usage'
import type { WebSearchStep } from '~~/server/utils/ai/web-search-cost'
import { createError, createRequestLogger, log } from 'evlog'
import { z } from 'zod'
import { GOOGLE_SERVICES } from '#shared/utils/google-tool-catalog'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { ulid } from 'ulid'
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  smoothStream,
  hasToolCall,
  stepCountIs,
  convertToModelMessages,
  readUIMessageStream,
  toUIMessageStream,
  isToolUIPart,
} from 'ai'
import * as schema from '~~/server/db/schema'
import {
  buildMessageUsage,
  addImageGenerationCostToUsage,
  sumMessageUsages,
  addAutoWebSearchUsage,
  addKnowledgeContextUsage,
  addSearchUsage,
  sumLanguageModelUsages,
} from '~~/server/utils/ai/message-usage'
import {
  resolveSearchRates,
  resolveSearchUsage,
} from '~~/server/utils/ai/search-usage'
import { getImageGenerationCost } from '~~/server/utils/ai/image-generation-cost'
import {
  trackFirstChatMessage,
  trackFirstSendAttempt,
  trackFirstSendFailure,
} from '~~/server/utils/analytics/chat-activation'
import {
  getRequestId,
  isInvalidToolInputError,
  normalizeChatError,
  normalizeModelToolCallError,
  normalizeToolExecutionError,
} from '~~/server/utils/chats/errors'
import { recordStreamError } from '~~/server/utils/chats/stream-error-telemetry'
import {
  emitSourcesForExternalSearchResults,
  filterRecoverableUIMessageStreamErrors,
  insertParagraphBreakAfterNonTextGap,
} from '~~/server/utils/chats/filter-ui-message-stream'
import { assertInputFilesSupported } from '~~/server/utils/chats/input-file-support'
import {
  assertFilesDeliverable,
  assertOnlyDeliverableFileParts,
} from '~~/server/utils/chats/file-delivery-check'
import { CODE_EXECUTION_FILE_DELIVERY } from '#shared/utils/file-delivery'
import {
  OFFICE_MEDIA_TYPES,
  WORKBOOK_MAP_TEXT_VERSION,
  isOfficeMediaType,
} from '#shared/utils/office-files'
import { isGoogleWorkbookMapFile } from '#shared/utils/google-sheets'
import { insertMessageWithPublicId } from '~~/server/utils/chats/insert-message'
import type { HistoryBudgetResult } from '~~/server/utils/chats/history-budget'
import {
  fitHistoryToContextWindow,
  listFilesOfOmittedHistory,
  resolvePlanningWindow,
} from '~~/server/utils/chats/history-budget'
import {
  appendTextAsLastUserTurn,
  appendTextToLastUserTurn,
  buildKnowledgeMediaTurns,
  buildMessagesForModel,
} from '~~/server/utils/chats/model-turns'
import type { KnowledgeMediaFilePart } from '~~/server/utils/chats/model-turns'
import {
  hasMeaningfulAssistantParts,
  persistUserMessage,
} from '~~/server/utils/chats/persist-user-message'
import {
  chatToolSchema,
  chatToolsSchema,
  generationRunIdSchema,
  incomingUserMessageSchema,
  requestTimeZoneSchema,
  toolApprovalContinuationBodySchema,
  toolRoundContinuationBodySchema,
} from '~~/server/utils/chats/request-schema'
import { messageVoiceInputListSchema } from '#shared/utils/voice-input'
import type {
  ToolApprovalContinuationBody,
  ToolRoundContinuationBody,
} from '~~/server/utils/chats/request-schema'
import {
  getActiveShareForChat,
  syncChatShareFiles,
} from '~~/server/utils/chats/share'
import { summarizeSdkWarnings } from '~~/server/utils/ai/sdk-warnings'
import { createCarriedMediaTypePredicate } from '~~/server/utils/files/carried-media-types'
import { assertGatewayImageInputSupported } from '~~/server/utils/gateways/image-input-support'
import {
  extractStorageKeyFromFileUrl,
  getOwnedFilesByStorageKeys,
  validateMessageFilePolicy,
} from '~~/server/utils/files/file-governance'
import type { OwnedFile } from '~~/server/utils/files/file-governance'
import { getModelContextGeneratedFileStorageKeys } from '~~/server/utils/files/generated-files-context'
import {
  normalizeAssistantMessagePartsForPersistence as normalizeAssistantParts,
  buildModelContextMessages,
  getGeneratedImageFileIds,
  getModelContextFileStorageKeys,
  isKnownImageGenerationModel,
  persistGatewayGeneratedImageParts,
  stripUndeliveredInlineDataParts,
} from '~~/server/utils/files/assistant-files'
import {
  createImageGenerationTool,
  findPreviousGeneratedImage,
  getImageEditSourceImages,
} from '~~/server/utils/ai/image-generation'
import {
  loadOwnedGeneratedImageDataUrl,
} from '~~/server/utils/files/convert-files-for-ai'
import {
  GENERATION_STOPPED_REASON,
  confirmLeaseHolder,
  createGenerationRunId,
  endDisconnectedRun,
  type GenerationRun,
  type GenerationRunState,
  putGenerationLease,
  readGenerationLeaseState,
  startGenerationRun,
} from '~~/server/utils/chats/generation-lease'
import { readBackgroundRound } from '~~/server/utils/chats/background/context'
import { createChatHandover } from '~~/server/utils/chats/background/handover'
import type { ChatHandover } from '~~/server/utils/chats/background/handover'
import {
  createToolBudgetPart,
  settleInterruptedParts,
} from '~~/server/utils/chats/background/interrupted-parts'
import { resolvePageAccess } from '~~/server/utils/chats/background/page-access'
import { getUsageCostUsd } from '~~/server/utils/chats/background/runs'
import { readBackgroundTaskSettings } from '~~/server/utils/chats/background/settings'
import { generationInProgressKvKey } from '~~/server/utils/chats/generation-in-progress'
import { startStreamHeartbeat } from '~~/server/utils/chats/stream-heartbeat'
import { CHAT_GOOGLE_DATA_PART_TYPE } from '#shared/utils/google-data-recipient'
import {
  logClientDisconnect,
  withClientDisconnectResponse,
} from '~~/server/utils/chats/stream-disconnect'
import {
  deleteStoppedReplies,
  finalizeStoppedReplyParts,
  isReplaceableReply,
  findStoppedRepliesAfter,
  loadMessagesAfterUserMessage,
  takeTurnReplies,
} from '~~/server/utils/chats/stopped-replies'
import type { MessageAfterUserMessage } from '~~/server/utils/chats/stopped-replies'
import { hasReplyStoppedPart } from '#shared/utils/chat-reply-stopped'
import {
  resolveStreamTimeout,
  withVisibleTimeoutErrors,
} from '~~/server/utils/ai/stream-stall'
import {
  isPersistedImageGenerationFailureText,
} from '~~/server/utils/ai/image-generation-errors'
import {
  findForceableSearchToolName,
  resolveToolLoop,
  TOOL_LOOP_CONTINUATION_TIMEOUT_MS,
  toolRequiresFollowUpTurn,
  withForcedFirstSearchStep,
} from '~~/server/utils/ai/tool-loop'
import { buildChatInstructions } from '~~/server/utils/ai/chat-instructions'
import { buildCurrentDateInstruction } from '~~/server/utils/ai/current-date-instruction'
import { loadKnowledgeSendData } from '~~/server/utils/knowledge/send-data'
import type { KnowledgeSendData } from '~~/server/utils/knowledge/send-data'
import {
  commitKnowledgeChange,
  ensureKnowledgePackFresh,
} from '~~/server/utils/knowledge/pack'
import {
  estimateHistoryTokens,
  estimateKnowledgeReserveTokens,
  holdsUntrustedKnowledge,
  resolveProjectKnowledgeContext,
  withMemoryApprovalNotice,
} from '~~/server/utils/knowledge/context'
import type {
  KnowledgeSendModel,
  ProjectKnowledgeContext,
} from '~~/server/utils/knowledge/context'
import {
  createKnowledgeBudget,
  getKnowledgeTools,
} from '~~/server/utils/knowledge/tools'
import { buildKnowledgeExcerpts } from '~~/server/utils/knowledge/pre-retrieval'
import { searchKnowledgeWithRerank } from '~~/server/utils/knowledge/rerank'
import { readPreviousKnowledgeMode } from '~~/server/utils/knowledge/previous-mode'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { getChatSearchTools } from '~~/server/utils/memory/tools'
import { createJevRerankModelResolver } from '~~/server/utils/jev/rerank'
import type { JevRerankModelResolver } from '~~/server/utils/jev/rerank'
import {
  createChatSearchBudget,
} from '~~/server/utils/memory/tools/chat-search-budget'
import { CHAT_SEARCH_MAX_CALLS_PER_TURN } from '~~/server/utils/memory/tools/constants'
import { isMemoryPermissionToolName } from '#shared/utils/memory-tool-permissions'
import { buildDocumentApprovalEntries } from '~~/server/utils/documents/approval-entries'
import {
  listBlockedDocumentPermissions,
  loadDocumentPermissions,
} from '~~/server/utils/documents/tool-permissions'
import { buildBlockedDocumentToolsLine } from '#shared/utils/document-tool-permissions'
import {
  createUntrustedContentGuard,
  isConnectorToolName,
  presetUntrustedContent,
} from '~~/server/utils/tool-approval/untrusted-results'
import type {
  PresetUntrustedContent,
  UntrustedContentGuard,
} from '~~/server/utils/tool-approval/untrusted-results'
import { loadMemoryToolPermissionModes } from '~~/server/utils/memory/tools/permissions'
import {
  buildPastChatChipPart,
  resolvePastChatPreRetrieval,
} from '~~/server/utils/memory/tools/pre-retrieval'
import type { PastChatPreRetrieval } from '~~/server/utils/memory/tools/pre-retrieval'
import {
  isChatSearchToolEnabled,
  isMemoryToolsEnabled,
} from '~~/server/utils/memory/tools/enabled'
import { getMemoryTools } from '~~/server/utils/memory/tools/memory-tools'
import { loadResumedMemoryResults } from '~~/server/utils/memory/tools/resumed-results'
import { redactMemoryToolPartsForPersistence } from '~~/server/utils/memory/persist-redaction'
import { redactSearchToolPartsForPersistence } from '~~/server/utils/search/persist-redaction'
import {
  buildMemoryInstructions,
  loadMemorySettingsFailClosed,
  readUserMessageText,
} from '~~/server/utils/memory/chat-context'
import type {
  CollectedSearchResult,
  SearchAnswerContinuationResult,
  SearchAnswerContinuationRun,
  SearchAnswerContinuationStep,
  SearchAnswerOutcome,
} from '~~/server/utils/ai/search-answer-continuation'
import {
  shouldNudgeNativeWebSearch,
} from '~~/server/utils/ai/native-search-instruction'
import {
  buildSearchAnswerContinuationMessages,
  capContinuationReasoningEffort,
  hasVisibleTextAfterLastFollowUpTool,
  isFollowUpToolPart,
  withSearchAnswerGuarantee,
} from '~~/server/utils/ai/search-answer-continuation'
import {
  omitPromptCacheControl,
  withOmittedCacheWrites,
} from '~~/server/utils/ai/prompt-cache-control'
import { isOpenProject } from '~~/server/utils/projects/access'
import { buildProjectSystemPrompt } from '~~/server/utils/projects/instructions'
import {
  holdsWorkOfColleagues,
} from '~~/server/utils/projects/colleague-work'
import { resolveLegacyProjectMemory } from '~~/server/utils/projects/legacy-memory'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  indexMessagesForSearch,
  safeDecodePublicId,
} from '~~/server/utils/search/index-writer'
import { getBraveWebSearchTools } from '~~/server/utils/search/brave'
import { getExaWebSearchTools } from '~~/server/utils/search/exa'
import {
  DEFAULT_EXA_SEARCH_LEVEL,
  EXA_SEARCH_LEVELS,
  normalizeExaSearchLevel,
} from '#shared/utils/exa-search-level'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import {
  createExternalSearchBudget,
  EXTERNAL_SEARCH_MAX_TOOL_STEPS,
} from '~~/server/utils/search/search-budget'
import {
  resolveExternalSearchScreener,
} from '~~/server/utils/search/injection-screening'
import {
  DEFAULT_WEB_SEARCH_MODE,
  WEB_SEARCH_MODES,
} from '#shared/utils/auto-web-search'
import type { Tools } from '#shared/types/chats.d'
import type { AutoWebSearchOutcome } from '#shared/utils/auto-web-search'
import { JEV_AUTO_WEB_SEARCH } from '#shared/utils/jev-policy'
import {
  collectAutoWebSearchCandidateTools,
  buildAutoWebSearchResultLog,
  hasFirstMessageAutoWebSearchDecision,
  recordFirstMessageAutoWebSearchDecision,
  startAutoWebSearch,
} from '~~/server/utils/chats/auto-web-search'
import type { AutoWebSearchRun } from '~~/server/utils/chats/auto-web-search'
import { readSendPathTurns } from '~~/server/utils/jev/send-path'
import type { ExternalSearchProviderId } from '~~/server/utils/search/types.d'
import {
  defineEventHandler,
  getRequestURL,
  readValidatedBody,
} from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  resolveRequestOrigin,
  resolveRequestPublicOrigin,
} from '~~/server/utils/request-public-origin'
import { getCapabilityTools } from '~~/server/capabilities/index'
import { getAllowedArtifactKinds } from '~~/server/capabilities/artifacts'
import { buildDocumentsContextLine } from '~~/server/capabilities/documents'
import {
  rewriteDocumentToolParts,
} from '~~/server/utils/documents/message-parts'
import {
  collectMessageDocumentIds,
  linkDocumentsToMessage,
} from '~~/server/utils/documents/link-message'
import { loadResumedDocumentReads } from '~~/server/utils/documents/resumed-reads'
import {
  attachKeptViewedImages,
  loadKeptViewedImages,
} from '~~/server/utils/documents/view-images-tool'
import {
  countModelMessageImages,
  createRequestImageCounter,
} from '~~/server/utils/ai/request-images'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import {
  DOCUMENT_FEATURE_KEYS,
  DOCUMENT_FORMATS,
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_TOOL_NAME,
} from '#shared/utils/documents'
import { buildArtifactInstructions } from '~~/server/utils/ai/artifact-tools'
import { buildImageRequestInstruction } from '~~/server/utils/ai/image-request-instruction'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { collectArtifactAttachments } from '#shared/utils/artifacts'
import { resolveArtifactAttachmentParts } from '~~/server/utils/artifacts/attachments'
import { resolveDriveFileParts } from '~~/server/utils/google/drive-parts'
import type { GoogleToolCallRecord } from '~~/server/utils/google/tool-call-log'
import { buildArtifactContextBlock } from '~~/server/utils/artifacts/context'
import {
  ARTIFACT_TOOL_NAMES,
  collectReferencedArtifactIds,
  isArtifactToolName,
  rewriteArtifactToolParts,
} from '~~/server/utils/artifacts/message-parts'
import { resolveSendFeatures } from '~~/server/utils/features/send-features'
import { useFeatureContext } from '~~/server/utils/features/context'
import { SKILL_TOOL_STEPS } from '#shared/utils/skills-policy'
import {
  findSkillInvocation,
  isDataSkillInvocationPart,
  isSkillToolName,
} from '#shared/utils/skills/runtime'
import {
  createSkillInvocationUnavailableError,
  loadSkillInvocationContent,
  resolveSkillInvocationPart,
} from '~~/server/utils/skills/runtime/invocation'
import {
  appendSkillActivationParts,
  redactSkillToolPartsForPersistence,
} from '~~/server/utils/skills/runtime/persist'
import { prepareSkillsForSend } from '~~/server/utils/skills/runtime/send'
import { listBuiltinSkillsForSend } from '~~/server/utils/skills/builtin-access'
import {
  findOpenVoiceCall,
  listSpokenQuestionIds,
  readVoiceCallRecipient,
  resolveSendVoiceCall,
  SPOKEN_REPLY_INSTRUCTION,
  withSpokenReplyReminders,
} from '~~/server/utils/voice-chat/send'
import { SKILL_SCRIPTS_GATE_TOOL_NAME } from '#shared/utils/skills/scripts'
import {
  buildSkillScriptsInstruction,
  prepareSkillScriptsForSend,
} from '~~/server/utils/skills/send-container-options'
import type { SkillScriptsAttachment } from '~~/server/utils/skills/send-container-options'
import {
  prepareSkillSelection,
  resolveSkillSelection,
} from '~~/server/utils/skills/jev/selection'
import {
  CONNECTORS_PER_SEND,
  CONNECTORS_PER_SPACE,
  canForwardConnectorImages,
  resolveConnectorToolMode,
  CONNECTOR_SSE_PER_SEND,
  CONNECTOR_STEPS_PER_TURN,
  CONNECTOR_TOOLS_PER_REQUEST,
  CONNECTOR_TOOL_DEFINITIONS_MAX_BYTES,
} from '#shared/utils/connectors-policy'
import { TOOL_APPROVAL_BUILT_IN_CALLS_PER_TURN } from '#shared/utils/tool-approval-policy'
import { isBesidkaChatToolName } from '#shared/utils/besidka-tool-permissions'
import { isGoogleToolName } from '#shared/utils/google-tool-approvals'
import { findBuiltinCommandInvocation } from '#shared/utils/builtin-commands'
import {
  createBuiltinCommandUnavailableError,
  resolveBuiltinCommandPart,
  respondWithBuiltinCommand,
} from '~~/server/utils/chats/builtin-commands'
import {
  CONNECTOR_SIGN_IN_STEPS,
  isToolIndexLoadToolName,
  TOOL_INDEX_CATALOG_STEPS,
  TOOL_INDEX_LOAD_STEPS,
  TOOL_INDEX_RESERVED_BYTES,
  TOOL_INDEX_RESERVED_TOOLS,
} from '#shared/utils/tool-index'
import {
  createToolIndex,
  fitUpFrontTools,
  keepsFixedToolList,
  selectFixedToolListEntries,
} from '~~/server/utils/ai/tool-index'
import { matchToolIndexEntries } from '~~/server/utils/ai/tool-index-prefetch'
import type { ToolIndex } from '~~/server/utils/ai/tool-index'
import type { BesidkaChatToolsRun } from '~~/server/utils/besidka-tools/chat-adapter'
import type { ClearedCallCheck } from '~~/server/utils/tool-approval/send'
import {
  hasSignedAnthropicReasoning,
  withAnthropicThinkingBinding,
} from '~~/server/utils/ai/anthropic-thinking-binding'
import type {
  AnthropicThinkingOption,
} from '~~/server/utils/providers/anthropic'
import { CONNECTORS_NOTICE_PART_TYPE } from '#shared/utils/connectors-parts'
import type { ConnectorConsentItem } from '#shared/utils/connectors-consent'
import { createGoogleToolsWithheldPart } from '#shared/utils/google-tools-withheld'
import type {
  GoogleExpiredClient,
  GoogleToolsWithheldReason,
} from '#shared/utils/google-tools-withheld'
import {
  auditConnectorCall,
  createConnectorArgsHasher,
} from '~~/server/utils/connectors/audit'
import {
  listChatConnectorStates,
  persistChatConnectorSelection,
  planSendConnectors,
} from '~~/server/utils/connectors/chat-selection'
import {
  createConnectorSignInTool,
  listWaitingConnectors,
} from '~~/server/utils/connectors/sign-in-tool'
import { createConnectorGate } from '~~/server/utils/organizations/connector-rules'
import { listSpaceConnectors } from '~~/server/utils/organizations/shared-connections'
import { getConnectorRefusalText } from '#shared/utils/organization-connectors'
import { redactConnectorToolPartsForPersistence } from '~~/server/utils/connectors/persist'
import {
  CONNECTOR_APPROVAL_INSTRUCTIONS,
  CONNECTOR_INSTRUCTIONS,
  getConnectorTools,
} from '~~/server/utils/connectors/send-tools'
import type { ConnectorToolsRun } from '~~/server/utils/connectors/send-tools'
import {
  createConnectorImageSaver,
  linkConnectorImagesToMessage,
} from '~~/server/utils/connectors/image-saver'
import { collectConnectorImageFileIds } from '#shared/utils/connector-image-parts'
import type { ConnectorImageSaver } from '~~/server/utils/connectors/image-saver'
import {
  attachKeptConnectorImages,
  keptConnectorImageLineIndexes,
  loadKeptConnectorImages,
} from '~~/server/utils/connectors/kept-images'
import type { KeptConnectorImages } from '~~/server/utils/connectors/kept-images'
import { withConnectorImageParts } from '~~/server/utils/connectors/image-parts-stream'
import {
  settleConnectorToolCall,
} from '~~/server/utils/connectors/store'
import { hasAwaitingApprovalToolPart } from '#shared/utils/tool-approval-parts'
import {
  buildContinuationReplayChunks,
  buildPersistedAssistantReplayChunks,
} from '~~/server/utils/chats/replay-persisted-assistant'
import {
  deleteToolApprovalChatRecords,
  deleteToolApprovalTurn,
  putToolApprovalResults,
} from '~~/server/utils/tool-approval/kv'
import { useToolApprovalSecret } from '~~/server/utils/tool-approval/secret'
import { loadWebSearchPrivateReadMode } from '~~/server/utils/search/private-read-permission'
import { WEB_SEARCH_PRIVATE_READ_DEFAULT_MODE } from '#shared/utils/web-search-permission'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import { createGoogleRunGate } from '~~/server/utils/tool-approval/google-run-gate'
import {
  buildMemoryApprovalEntries,
  chatHasAwaitingApproval,
  countChatGrantRuns,
  countGrantRuns,
  createSendToolApproval,
  createToolApprovalStreamCollector,
  hasGuardedProviderTool,
  hasBesidkaToolResult,
  presetApprovalTaint,
  recordToolApprovalPause,
  sendsWebSearch,
  withholdProviderTools,
  failWithheldProviderCalls,
  stopsOnWithheldProviderCall,
  withProviderToolEgressGuard,
} from '~~/server/utils/tool-approval/send'
import {
  createApprovalState,
  recordGoogleToolContent,
} from '~~/server/utils/tool-approval/state'
import { createToolRoundApprovalState } from '~~/server/utils/tool-approval/round-state'
import {
  buildGoogleResultStash,
  chatHoldsGoogleData,
  chatHoldsGoogleToolContent,
  chatMarkedOriginExtras,
  deleteGoogleToolResults,
  googleToolCallIdsOf,
  hasGoogleToolResult,
  holdsStickyGoogleFlagTrigger,
  isGoogleToolResultContent,
  loadGoogleToolResults,
  redactGoogleToolPartsForPersistence,
  withholdCodeExecutionForGoogleToolContent,
} from '~~/server/utils/tool-approval/google'
import {
  buildTransientResultStash,
  deleteTransientResults,
  loadTransientResults,
} from '~~/server/utils/tool-approval/transient-results'
import {
  declaresRunCode,
  getGoogleSendTools,
  hasUnremovableProviderTool,
  planGoogleSendTools,
  withGoogleSendTools,
} from '~~/server/utils/tool-approval/google-send-tools'
import {
  assertGoogleDataRecipient,
  decideGoogleDataGuard,
  buildGoogleContentPersistStatements,
  disabledRerankModelResolver,
  flagChatGoogleData,
  mayOfferConnectorsWithGoogleData,
  googleSafeguardGatewayErrorOverride,
  resolveSendGoogleContent,
  withGoogleTaintRerankStop,
  withoutWebSearchForGoogleData,
} from '~~/server/utils/google/data-guard'
import {
  createGoogleDataFlagger,
  withGoogleDataFlag,
} from '~~/server/utils/google/send-flag'
import {
  TOOL_ROUND_CONTINUE_PROMPT,
  TOOL_ROUND_STALE_CODE,
  resolveToolBudgetReason,
  toolRoundClaimId,
  toolRoundFinalInstructions,
  withToolBudgetPart,
} from '~~/server/utils/ai/tool-rounds'
import {
  TOOL_ROUNDS_PER_MESSAGE,
  canContinueToolRound,
  readEndingToolBudget,
  readLastToolRound,
} from '#shared/utils/tool-rounds'
import type { ToolBudgetPartData } from '#shared/utils/tool-rounds'
import {
  applyRememberGrants,
  assertEndsWithApprovalResponse,
  buildResumedAssistantMessages,
  claimContinuation,
  classifyDuplicateContinuation,
  connectorAuditApprovalOf,
  consumeToolApprovalResponses,
  createInterruptedError,
  decideContinuation,
  findContinuationTurn,
  isPrivateReadWebSearchDecision,
  findExistingClaims,
  loadContinuation,
  settleClaimedContinuation,
  startClaimHeartbeats,
  wrapApprovedExecutions,
} from '~~/server/utils/tool-approval/continuation'
import type {
  ApprovedToolResult,
  ClaimHeartbeats,
  ContinuationDecision,
  LoadedContinuation,
  StashedResult,
} from '~~/server/utils/tool-approval/continuation'
import type { ToolApprovalClaimOwner } from '~~/server/utils/tool-approval/claims'
import { expireUnfinishedClaims } from '~~/server/utils/tool-approval/claims'
import {
  GEMINI_2_5_MODEL_PREFIX,
  appendAnthropicContainerUploads,
  canRunCodeTakeEarlierFiles,
  fitEarlierRunCodeFiles,
  resolveCodeExecutionGate,
  resolveContinuationFilesGate,
  resolveCodeExecutionRatesFromConfig,
  startCodeExecutionSession,
  withAnthropicContainerForwarding,
} from '~~/server/utils/code-execution/send'
import type { CodeExecutionSession } from '~~/server/utils/code-execution/send'
import {
  buildRunCodeRequestApprovalEntry,
  canOfferRunCodeRequest,
  createRunCodeRequestTool,
  hasTurnedOnRunCode,
  loadRunCodeRequestMode,
  readRunCodeRequestCallFileIds,
  withholdCodeExecutionForBlockedMode,
} from '~~/server/utils/code-execution/run-code-request'
import {
  readRunCodeRequestFileIds,
  resolveChatInputFiles,
  resolveRecentChatInputFiles,
} from '~~/server/utils/code-execution/chat-input-files'
import {
  RUN_CODE_REQUEST_DEFAULT_MODE,
  RUN_CODE_REQUEST_TOOL_NAME,
  isRunCodeRequestToolName,
} from '#shared/utils/run-code-request'
import { meterSearchTools } from '~~/server/utils/keys/search-meter'
import { createCodeExecutionStream } from '~~/server/utils/code-execution/stream'
import { OMITTED_CONTEXT_FILES_PART_TYPE } from '#shared/utils/model-context-omissions'
import { KNOWLEDGE_NOTICE_PART_TYPE } from '#shared/utils/knowledge-notice'
import {
  SKIPPED_FILES_SUMMARY_INSTRUCTIONS,
  mergeContinuationResults,
  readLastUserText,
  withSkippedFilesSummary,
} from '~~/server/utils/code-execution/skipped-files-summary'
import {
  createRunCodeSaveBridge,
  createSaveRunCodeFilesTool,
} from '~~/server/utils/code-execution/save-files-tool'
import { finalizeCodeExecutionParts } from '~~/server/utils/code-execution/message-parts'
import {
  assertModelTransferConsent,
  assertProviderTransferConsent,
  requireLegalConsent,
} from '~~/server/utils/legal/consent'
import type {
  ResolvedKey,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import {
  createMissingKeyError,
  readKeyOwnerType,
} from '~~/server/utils/keys/owner-copy'
import { resolveKey, spaceKeyScope } from '~~/server/utils/keys/resolver'
import { withSiteKeys } from '~~/server/utils/site/free-access'
import {
  countFreeTextTokens,
  countFreeTurnTokens,
  toFreeSendModel,
} from '~~/server/utils/site/free-send'
import {
  assertGoogleDataOnSiteKey,
  assertPartsOnSiteKey,
  withoutOffOfferFeatures,
  withoutOffOfferTools,
} from '~~/server/utils/site/free-access-tools'
import {
  findModelPayer,
  refuseToolsOnSiteKey,
  resolveFirstMessageTools,
} from '~~/server/utils/site/free-access-send'
import { assertSpaceHasKeys } from '~~/server/utils/spaces/keys'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import {
  assertModelAllowed,
  getOffTools,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { resolveChatMemorySettings } from '~~/server/utils/spaces/memory'
import { loadProjectMemoryState } from '~~/server/utils/projects/memory-state'
import {
  loadSharedMemoryForChat,
} from '~~/server/utils/projects/shared-memory-prompt'

const chatSendBodySchema = z.object({
  model: z.string().nonempty(),
  gateway: z.enum(gatewayIds).optional(),
  tools: chatToolsSchema,
  reasoning: z.enum(['off', 'low', 'medium', 'high']).default('off'),
  exaSearchLevel: z.enum(EXA_SEARCH_LEVELS)
    .default(DEFAULT_EXA_SEARCH_LEVEL),
  webSearchMode: z.enum(WEB_SEARCH_MODES).default(DEFAULT_WEB_SEARCH_MODE),
  connectorIds: z.array(z.string().max(64)).max(CONNECTORS_PER_SPACE)
    .optional(),
  offConnectorIds: z.array(z.string().max(64)).max(CONNECTORS_PER_SPACE)
    .optional(),
  besidkaToolsEnabled: z.boolean().optional(),
  googleServicesOff: z.array(z.enum(GOOGLE_SERVICES))
    .max(GOOGLE_SERVICES.length)
    .refine(services => new Set(services).size === services.length)
    .optional(),
  runId: generationRunIdSchema,
  stoppedRunId: z.uuid().optional(),
  stoppedRunIds: z.array(z.uuid()).max(2).optional(),
  timeZone: requestTimeZoneSchema,
  messages: z.array(incomingUserMessageSchema).length(1),
  voiceInput: messageVoiceInputListSchema.optional(),
  voiceCallId: z.string().min(1).max(64).optional(),
})

type ChatSendBody = z.infer<typeof chatSendBodySchema>

const chatRequestBodySchema = z.union([
  toolApprovalContinuationBodySchema,
  toolRoundContinuationBodySchema,
  chatSendBodySchema,
])

/**
 * A request that continues a stored reply: the answers to its approvals, or
 * (`round` set) the next round of a long tool task, which answers nothing.
 */
interface ToolApprovalResume {
  owner: ToolApprovalClaimOwner
  assistant: {
    id: string
    publicId: string | null
    parts: UIMessage['parts']
    usage: MessageUsage | null
  }
  loaded: Pick<LoadedContinuation, 'state' | 'answers'>
  stashedResults?: ReadonlyMap<string, StashedResult>
  round?: number
  runCode?: boolean
}

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const params = z.object({
    slug: z.ulid(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const body = await readValidatedBody(
    event,
    chatRequestBodySchema.safeParse,
  )

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const currentDateInstruction = buildCurrentDateInstruction(
    new Date(),
    body.data.timeZone,
  )
  const continuationRequest = 'approval' in body.data
    ? body.data.approval
    : null
  const roundRequest = 'continue' in body.data
    ? body.data.continue
    : null
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)

  const db = useDb()
  const [legalConsent, storedChat] = await Promise.all([
    requireLegalConsent(userId, db),
    db.query.chats.findFirst({
      where: {
        slug: params.data.slug,
        userId,
        RAW: isInReachableSpace,
      },
      columns: {
        id: true,
        projectId: true,
        organizationId: true,
        branchedFromShareSlug: true,
        googleDataAt: true,
      },
      extras: chatMarkedOriginExtras(),
      with: {
        project: {
          where: { RAW: table => isOpenProject(table, userId) },
          columns: {
            id: true,
            userId: true,
            name: true,
            instructions: true,
            instructionsUpdatedBy: true,
            audience: true,
            filesGivenAt: true,
            memory: true,
            organizationId: true,
            memoryStatus: true,
            memoryMigratedAt: true,
            memoryUpdatedAt: true,
            memoryDirtyAt: true,
            memoryProvider: true,
            memoryModel: true,
            memoryError: true,
            memoryAutoUpdate: true,
            memoryAutoUpdateEnabledAt: true,
            useAccountMemory: true,
          },
        },
        messages: {
          columns: {
            id: true,
            publicId: true,
            role: true,
            parts: true,
            tools: true,
            reasoning: true,
            usage: true,
            createdAt: true,
            voiceCallId: true,
          },
          // Persistence order is load-bearing: previousMessages is the model
          // context AND the basis for detecting whether a re-sent user message
          // already has a persisted assistant reply (issue #263). id is the
          // autoincrement integer primary key, so ascending id is insertion
          // order, making the user/assistant adjacency deterministic instead
          // of relying on the implicit D1 rowid ordering.
          orderBy: { id: 'asc' },
        },
      },
    }),
  ])

  if (!storedChat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  const chat = {
    ...storedChat,
    projectId: storedChat.project ? storedChat.projectId : null,
  }
  const ownProject = chat.project?.userId === userId ? chat.project : null
  const ownProjectId = ownProject ? chat.projectId : null
  const knowledgeProject = ownProject ?? (
    chat.project?.filesGivenAt ? chat.project : null
  )
  const { organizationId } = chat
  const projectMemoryState = chat.project
    ? await loadProjectMemoryState(db, userId, chat.project)
    : null
  const keyScope = spaceKeyScope(userId, organizationId, 'chat')
  const modelKeyScope = await withSiteKeys(event, keyScope, 'chat', logger)

  await assertSpaceHasKeys(modelKeyScope)

  const backgroundRound = readBackgroundRound(event)
  const isBackgroundActive = (await resolveSendFeatures(
    event,
    [BACKGROUND_TASKS_FEATURE_KEY],
    chat.organizationId,
    logger,
  )).isFeatureActive(BACKGROUND_TASKS_FEATURE_KEY)

  if (isBackgroundActive && !backgroundRound) {
    const access = await resolvePageAccess({
      db,
      chat,
      request: 'messages' in body.data
        ? { kind: 'send', messageId: body.data.messages[0]?.id }
        : { kind: 'continuation' },
      logger,
    })

    if (access === 'wait') {
      return createGenerationPendingResponse()
    }
  }

  let holdsGoogleData = chatHoldsGoogleData({
    googleDataAt: chat.googleDataAt,
    messages: chat.messages,
    holdsMarkedOrigin: chat.holdsMarkedOrigin,
  })

  if (holdsGoogleData && !chat.googleDataAt) {
    await flagChatGoogleData(db, chat.id, false)
  }

  let sendHoldsGoogleTaint: () => boolean = () => false
  const isGoogleDerivedSend = () => holdsGoogleData || sendHoldsGoogleTaint()
  let resume: ToolApprovalResume | null = null
  let sendBody: ChatSendBody

  if (continuationRequest) {
    const prepared = await prepareToolApprovalContinuation({
      event,
      db,
      userId,
      chat,
      request: continuationRequest,
      logger,
    })

    if ('response' in prepared) {
      return prepared.response
    }

    resume = prepared.resume
    sendBody = prepared.sendBody
  } else if (roundRequest) {
    const prepared = await prepareToolRoundContinuation({
      event,
      db,
      userId,
      chat,
      request: roundRequest,
      endedRunIds: backgroundRound?.endedRunIds,
      logger,
    })

    if ('response' in prepared) {
      return prepared.response
    }

    resume = prepared.resume
    sendBody = prepared.sendBody
  } else {
    sendBody = body.data as ChatSendBody
  }

  const policy = await useOrganizationPolicy(event, chat.organizationId)
  const keyPayer = await findModelPayer({
    db,
    scope: modelKeyScope,
    gatewayId: sendBody.gateway,
    modelId: sendBody.model,
  })
  const offOfferTools = keyPayer?.offOfferTools ?? NO_OFF_OFFER_TOOLS
  const spaceOffTools = getOffTools(policy)
  const offTools = withOffOfferReasoning(spaceOffTools, offOfferTools)
  const isResume = resume !== null
  const firstUserMessage = chat.messages.length === 1
    && chat.messages[0]?.role === 'user'
    ? chat.messages[0]
    : undefined

  if (isResume) {
    sendBody = {
      ...sendBody,
      tools: withoutOffOfferTools(
        withoutOffTools(sendBody.tools, spaceOffTools),
        offOfferTools,
      ),
    }
  } else {
    await refuseOffTools({
      db,
      policy,
      tools: sendBody.tools,
      firstUserMessage,
    })
  }

  const holdsGoogleToolContent = chatHoldsGoogleToolContent([
    ...chat.messages,
    ...(resume ? [{ parts: resume.assistant.parts }] : []),
  ])
  const exaSearchLevel = sendBody.exaSearchLevel

  let reasoningLevel: ReasoningLevel = sendBody.gateway
    && !isGatewayReasoningSupported(sendBody.gateway)
    ? 'off'
    : limitReasoningLevel(sendBody.reasoning, offTools)

  logger.set({
    userId,
    chatId: chat.id,
    projectId: chat.projectId,
    reasoning: reasoningLevel,
    tools: sendBody.tools,
    ...(isResume ? { attributes: { toolApproval: { resume: true } } } : {}),
  })

  const {
    messages: newMessages,
    model: userModel,
    gateway: gatewayId,
  } = sendBody
  const newMessage = newMessages[0]

  if (!newMessage) {
    throw createError({
      message: 'No message provided',
      status: 400,
    })
  }

  const isStoredUserMessage = chat.messages.some((message) => {
    return message.role === 'user'
      && (message.publicId ?? message.id) === newMessage.id
  })
  const sentBuiltinCommand = isResume
    ? null
    : findBuiltinCommandInvocation(newMessage.parts)

  if (sentBuiltinCommand) {
    newMessage.parts = await resolveBuiltinCommandPart({
      event,
      organizationId: chat.organizationId,
      parts: newMessage.parts,
      logger,
      onUnavailable: isStoredUserMessage ? 'drop' : 'throw',
    })

    if (!findBuiltinCommandInvocation(newMessage.parts)) {
      throw createBuiltinCommandUnavailableError(sentBuiltinCommand.command)
    }

    return await respondWithBuiltinCommand({
      event,
      db,
      userId,
      chat: { ...chat, slug: params.data.slug },
      newMessage: {
        id: newMessage.id,
        parts: newMessage.parts as UIMessage['parts'],
      },
      logger,
    })
  }

  if (!isResume) {
    assertPartsOnSiteKey(modelKeyScope, newMessage.parts, offOfferTools)
  }

  newMessage.parts = await resolveArtifactAttachmentParts({
    event,
    db,
    userId,
    organizationId: chat.organizationId,
    parts: newMessage.parts,
    logger,
    onUnavailable: isStoredUserMessage ? 'drop' : 'throw',
  })
  newMessage.parts = await resolveDriveFileParts({
    userId,
    parts: newMessage.parts,
  })
  const hadSkillInvocation = newMessage.parts.some(isDataSkillInvocationPart)
  const builtinSkills = await listBuiltinSkillsForSend({
    event,
    db,
    userId,
    organizationId: chat.organizationId,
    logger,
  })

  newMessage.parts = await resolveSkillInvocationPart({
    event,
    db,
    userId,
    organizationId: chat.organizationId,
    parts: newMessage.parts,
    builtinSkills,
    logger,
    onUnavailable: isStoredUserMessage ? 'drop' : 'throw',
  })

  if (hadSkillInvocation && newMessage.parts.length === 0) {
    throw createSkillInvocationUnavailableError()
  }

  const skillInvocation = findSkillInvocation(newMessage.parts)
  const preloadedSkillInvocation = skillInvocation && !isStoredUserMessage
    ? await loadSkillInvocationContent({
      db,
      bucket: useFileStorage(),
      userId,
      invocation: skillInvocation,
      builtinSkills,
      logger,
    })
    : null

  if (skillInvocation && !isStoredUserMessage && !preloadedSkillInvocation) {
    throw createSkillInvocationUnavailableError()
  }

  const sendGoogleContent = await resolveSendGoogleContent({
    db,
    userId,
    chatMessages: chat.messages,
    newMessageParts: newMessage.parts,
  })

  if (holdsGoogleData || sendGoogleContent.holdsGoogleContent) {
    assertGoogleDataOnSiteKey(modelKeyScope, offOfferTools)
  }

  if (sendGoogleContent.holdsGoogleContent) {
    if (!holdsGoogleData || sendGoogleContent.newMessage) {
      await flagChatGoogleData(db, chat.id, sendGoogleContent.newMessage)
    }

    holdsGoogleData = true
  }

  const defaultTools = firstUserMessage
    ? resolveFirstMessageTools(
      modelKeyScope,
      firstUserMessage.tools || [],
      sendBody.tools,
    )
    : sendBody.tools
  const persistedSentMessage = firstUserMessage
    ?? chat.messages.find((message) => {
      return message.role === 'user'
        && (message.publicId ?? message.id) === newMessage.id
    })
  const autoWebSearchKv = useKV()
  const firstMessageDecisionKey = firstUserMessage
    && sendBody.webSearchMode === 'auto'
    ? {
      chatId: chat.id,
      messageId: firstUserMessage.publicId ?? firstUserMessage.id,
    }
    : null
  const isFirstMessageDecided = firstMessageDecisionKey
    ? await hasFirstMessageAutoWebSearchDecision(
      autoWebSearchKv,
      firstMessageDecisionKey,
    )
    : false
  const reusablePersistedTools = persistedSentMessage
    && (!firstUserMessage || isFirstMessageDecided)
    ? withoutOffOfferTools(
      withoutOffTools(persistedSentMessage.tools || [], spaceOffTools),
      offOfferTools,
    )
    : null
  const candidateTools = withoutWebSearchForGoogleData(
    collectAutoWebSearchCandidateTools({
      mode: sendBody.webSearchMode,
      defaultTools,
      persistedTools: reusablePersistedTools,
    }),
    holdsGoogleData,
  )
  const candidateBraveSearch = candidateTools.includes('web_search_brave')
  const candidateExaSearch = candidateTools.includes('web_search_exa')

  if (gatewayId) {
    const unsupportedGatewayTool = candidateTools
      .filter(isProviderResolvedTool)
      .find((candidateTool) => {
        return !isGatewayToolAllowed(gatewayId, candidateTool)
      })

    if (unsupportedGatewayTool) {
      throw createError({
        message: 'The selected tool is not supported for models routed through this gateway.',
        status: 400,
        why: `${gatewayId} does not support ${unsupportedGatewayTool} for gateway chat completions.`,
        fix: 'Turn off that tool, or choose a direct provider model.',
      })
    }
  }

  let provider: Provider | undefined
  let model: Model | undefined
  let requiredTools: ModelTool[] = []

  assertModelAllowed(policy, await withGatewayPrice(
    policy,
    { gatewayId, modelId: userModel },
    keyScope,
    logger,
  ))

  if (gatewayId) {
    assertModelTransferConsent(legalConsent, { gatewayId, modelId: userModel })

    await assertGatewayImageInputSupported({
      gatewayId,
      modelId: userModel,
      parts: newMessage.parts,
      logger,
    })
  } else {
    const resolved = useChatProvider(userModel)

    provider = resolved.provider
    model = resolved.model

    assertProviderTransferConsent(legalConsent, provider.id)

    reasoningLevel = resolveReasoningLevelForModel(
      model,
      reasoningLevel,
      offTools,
    )

    assertInputFilesSupported(
      newMessage.parts,
      getModelInputModalities(model),
      model.name,
    )

    requiredTools = getRequiredModelTools(model)

    if (
      requiredTools.includes('image_generation')
      && candidateTools.some(isWebSearchTool)
    ) {
      throw createError({
        message: 'The selected model does not support the requested tool.',
        status: 400,
        why: `${model.name} always generates images and cannot also perform a web search.`,
        fix: 'Choose a different model to enable web search.',
      })
    }

    if ((candidateBraveSearch || candidateExaSearch) && !model.toolCall) {
      throw createError({
        message: 'The selected model does not support the requested tool.',
        status: 400,
        why: `${model.name} does not support tool calling.`,
        fix: 'Choose a tool-calling model, or use the model\'s built-in web search.',
      })
    }

    const supportedTools = [...model.tools, ...requiredTools]
    const unsupportedTool = candidateTools
      .filter(isProviderResolvedTool)
      .find((candidateTool) => {
        return !supportedTools.includes(candidateTool)
      })

    if (unsupportedTool) {
      throw createError({
        message: 'The selected model does not support the requested tool.',
        status: 400,
        why: `${model.name} does not advertise ${unsupportedTool}.`,
        fix: 'Choose a supported model or turn off that tool.',
      })
    }
  }

  const sentModelId = model ? getControllerModelId(model) : userModel
  const keyOwner = keyPayer?.type ?? await readKeyOwnerType(
    modelKeyScope,
    (gatewayId
      ? keyProviderIdForGateway(gatewayId)
      : provider?.id) as UsableKeyProviderId,
    sentModelId,
  )

  if (keyOwner === 'site') {
    await refuseToolsOnSiteKey({
      db,
      scope: modelKeyScope,
      offOfferTools,
      tools: [...candidateTools, ...requiredTools],
      requestedTools: withoutWebSearchForGoogleData(
        sendBody.tools,
        holdsGoogleData,
      ),
      firstUserMessage,
    })
  }

  await assertGoogleDataRecipient({
    holdsGoogleData,
    db,
    scope: modelKeyScope,
    sentModelId,
    recipient: {
      providerId: provider?.id,
      gatewayId,
      modelId: model?.id ?? userModel,
    },
    gatewaySafeguardsSent: !!gatewayId,
    site: 'chat-send',
    continuation: continuationRequest !== null || roundRequest !== null,
    logger,
  })

  let braveKey: ResolvedKey | null = null
  let exaKey: ResolvedKey | null = null

  if (candidateBraveSearch) {
    braveKey = await resolveKey({
      db,
      scope: keyScope,
      provider: 'brave',
    })

    if (!braveKey) {
      throw createMissingKeyError(keyScope, 'Brave Search', {
        message: 'A Brave Search API key is required for this tool.',
        status: 400,
        why: 'No Brave Search API key is saved for this account.',
        fix: 'Add one at /profile/keys → Search Providers.',
      })
    }
  }

  if (candidateExaSearch) {
    exaKey = await resolveKey({
      db,
      scope: keyScope,
      provider: 'exa',
    })

    if (!exaKey) {
      throw createMissingKeyError(keyScope, 'Exa', {
        message: 'An Exa API key is required for this tool.',
        status: 400,
        why: 'No Exa API key is saved for this account.',
        fix: 'Add one at /profile/keys → Search Providers.',
      })
    }
  }

  const skillSelectionPlan = holdsGoogleData || offOfferTools.has('skills')
    ? null
    : await prepareSkillSelection({
      event,
      db,
      userId,
      scope: keyScope,
      projectId: ownProjectId,
      isResume,
      messageText: readUserMessageText(newMessage.parts),
      newMessageParts: newMessage.parts,
      storedMessages: chat.messages,
      logger,
    })
  const autoWebSearchRun: AutoWebSearchRun = holdsGoogleData
    ? {
      baseTools: withoutWebSearchForGoogleData(defaultTools, true),
      resolution: Promise.resolve({
        tools: withoutWebSearchForGoogleData(defaultTools, true),
        outcome: null,
        forceSearch: false,
      }),
    }
    : await startAutoWebSearch({
      db,
      scope: keyScope,
      mode: sendBody.webSearchMode,
      chosenTools: firstUserMessage ? defaultTools : sendBody.tools,
      defaultTools,
      persistedTools: reusablePersistedTools,
      messageText: readUserMessageText(newMessage.parts) ?? '',
      recentTurns: readSendPathTurns(
        chat.messages.filter((message) => {
          return message !== persistedSentMessage
        }),
        JEV_AUTO_WEB_SEARCH.recentTurns,
      ),
      extraJev: skillSelectionPlan?.extraJev ?? undefined,
      logger,
    })
  const isRunCodeResume = resume?.runCode === true
  const runCodeRequestFileIds = isRunCodeResume && resume
    ? [...new Set([
      ...readRunCodeRequestFileIds(resume.assistant.parts),
      ...resume.loaded.answers.flatMap((answer) => {
        return answer.response.approved
          && isRunCodeRequestToolName(answer.record.toolName)
          ? readRunCodeRequestCallFileIds(answer.record.input)
          : []
      }),
    ])]
    : []

  const runCodeChatMessages = [
    ...chat.messages,
    { id: -1, parts: newMessage.parts as unknown },
  ]

  function resolveRunCodeChatFiles(fileIds: string[]) {
    return resolveChatInputFiles({
      db,
      userId,
      messages: runCodeChatMessages,
      fileIds,
    })
  }

  const storedChatMessages = chat.messages

  async function resolveRecentRunCodeFiles() {
    try {
      return await resolveRecentChatInputFiles({
        db,
        userId,
        messages: storedChatMessages,
      })
    } catch (exception) {
      logger.set({
        attributes: {
          codeExecutionEarlierFiles: { error: exceptionMessage(exception) },
        },
      })

      return null
    }
  }

  let userRunCodeMode: ToolPermissionMode | undefined

  async function loadUserRunCodeMode(): Promise<ToolPermissionMode> {
    if (userRunCodeMode === undefined) {
      userRunCodeMode = await loadRunCodeRequestMode(userId, db)
    }

    return userRunCodeMode
  }

  async function loadRunCodeGateMode(): Promise<ToolPermissionMode | null> {
    const gateFeatures = await resolveSendFeatures(
      event,
      ['tool-approvals'],
      organizationId,
      logger,
    )

    if (!gateFeatures.isFeatureActive('tool-approvals')) {
      return null
    }

    return await loadUserRunCodeMode()
  }

  async function resolveSendCodeExecutionGate(tools: Tools) {
    const resolvedCodeExecutionGate = await resolveCodeExecutionGate({
      event,
      organizationId,
      requestedTools: gatewayId
        ? tools
        : [...new Set([...tools, ...requiredTools])],
      gatewayId,
      providerId: provider?.id,
      modelId: model?.id,
      logger,
    })
    const permittedCodeExecutionGate = resolvedCodeExecutionGate.active
      ? withholdCodeExecutionForBlockedMode(
        resolvedCodeExecutionGate,
        await loadRunCodeGateMode(),
      )
      : resolvedCodeExecutionGate

    if (permittedCodeExecutionGate !== resolvedCodeExecutionGate) {
      logger.set({
        attributes: {
          codeExecutionGate: { active: false, blockedByPermission: true },
        },
      })
    }

    return resolveContinuationFilesGate(
      withholdCodeExecutionForGoogleToolContent(
        permittedCodeExecutionGate,
        holdsGoogleToolContent,
      ),
      { isResume, isRunCodeResume },
    )
  }

  const codeExecutionFilesGate = await resolveSendCodeExecutionGate(
    autoWebSearchRun.baseTools,
  )

  const previousMessages = chat.messages
    .filter((message) => {
      return isPersistedMessageRole(message.role)
        && (
          message.role !== 'assistant'
          || hasMeaningfulAssistantParts(message.parts)
        )
    })
    .map(message => ({
      id: message.publicId ?? message.id,
      role: message.role,
      parts: message.parts,
      createdAt: message.createdAt,
      tools: message.tools,
      reasoning: message.reasoning,
      usage: message.usage,
    }))

  // Idempotent-retry guard for issue #263. When the client never receives a
  // finished stream (a mobile-Safari connection drop, a backgrounded tab, a
  // flaky last mile) it re-sends the same user message id. If that turn already
  // fully persisted server-side (user message + assistant reply), re-running
  // the model would recharge tokens and write a duplicate assistant row, and
  // re-inserting the user message would collide on messages.public_id (UNIQUE)
  // — the message-persist-failed reported in #263. Detect the assistant reply
  // already stored for this exact user message and replay it, so the user sees
  // the real response with no error and no extra cost.
  //
  // This is unambiguous in the current UI: a completed turn's user id is only
  // ever re-sent by a disconnect retry. The Regenerate button is gated on a
  // stopped/errored stream (canShowRegenerate -> displayRegenerate), and there
  // is no per-message regenerate that would legitimately expect a fresh
  // response for an already-answered message. Revisit this short-circuit if
  // such a feature is added.
  const persistedUserIndex = previousMessages.findIndex((message) => {
    return message.role === 'user' && message.id === newMessage.id
  })
  const persistedAssistantMessage = findPersistedAssistantReply(
    previousMessages,
    persistedUserIndex,
  )

  if (!isResume && newMessage.role === 'user' && persistedAssistantMessage) {
    logger.set({
      stage: 'replay-persisted-assistant',
      replayedAssistantPublicId: persistedAssistantMessage.id,
    })

    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        onError(error) {
          return JSON.stringify(normalizeChatError({
            error,
            event,
          }))
        },
        execute({ writer }) {
          const replayChunks = buildPersistedAssistantReplayChunks({
            publicId: persistedAssistantMessage.id,
            parts: persistedAssistantMessage.parts as UIMessage['parts'],
            usage: persistedAssistantMessage.usage,
            createdAt: persistedAssistantMessage.createdAt,
            sendReasoning: shouldSendReasoning(
              getReplayReasoningLevel(
                persistedAssistantMessage.reasoning,
                gatewayId,
                model,
              ),
              getReplayReasoningControlState(gatewayId, model),
            ),
          })

          for (const chunk of replayChunks) {
            writer.write(chunk)
          }
        },
      }),
    })
  }

  // Issue #275: a client that auto-recovers after iOS suspends/backgrounds the
  // page (visibilitychange) can resend this same user message id while the
  // original Worker invocation is still mid-generation (generation runs
  // 2-3 min; the client can return in seconds). Without this guard that
  // resend would fall through to a second concurrent streamText() call —
  // double-billing the provider and racing the unique messages.public_id
  // constraint. The flag is set for the duration of generation (see
  // execute() below) so a retry within that window gets a lightweight
  // "still working" signal instead of starting a duplicate generation.
  let supersededRunId: string | undefined
  const stoppedRunIds = isResume
    ? []
    : sendBody.stoppedRunIds
      ?? [sendBody.stoppedRunId].filter(runId => runId !== undefined)

  if (!isResume && newMessage.role === 'user' && persistedUserIndex >= 0) {
    const leaseState = await readGenerationLeaseState(
      useKV(),
      generationInProgressKvKey(chat.id, newMessage.id),
      { stoppedRunIds },
    )

    if (leaseState.state === 'stopped' || leaseState.state === 'stale') {
      supersededRunId = leaseState.lease.runId
      logger.set({
        attributes: { generationGuard: { takeover: leaseState.state } },
      })
    }

    if (leaseState.state === 'live') {
      logger.set({ stage: 'generation-in-progress' })

      return createUIMessageStreamResponse({
        stream: createUIMessageStream({
          execute({ writer }) {
            // No messageId on start and no metadata on finish — either would
            // make the AI SDK write() a message-list entry keyed by a fresh
            // id unrelated to the real in-progress assistant message, which
            // pushes a genuine (if content-less and hidden) extra message
            // into chatSdk.messages and pollutes later
            // shouldSurfaceEmptyAssistantResponse checks. transient: true
            // routes the pending signal to onData only, the same way — never
            // becoming a message part. This response should be a complete
            // no-op against the message list; only onData should observe it.
            writer.write({ type: 'start' })
            writer.write({
              type: 'data-generation-pending',
              data: {},
              transient: true,
            })
            writer.write({ type: 'finish' })
          },
        }),
      })
    }
  }

  const skillSelectionRun = autoWebSearchRun.resolution
    .then((resolution) => {
      return resolveSkillSelection(skillSelectionPlan, resolution.jevResult)
    })

  const resumedAssistantId = resume?.owner.messagePublicId ?? null
  const stoppedReplyIds = new Set(
    findStoppedRepliesAfter(previousMessages, persistedUserIndex),
  )
  const allMessages = [
    ...previousMessages.filter((message) => {
      return message.id !== newMessage.id
        && message.id !== resumedAssistantId
        && !stoppedReplyIds.has(message.id)
    }),
    newMessage,
  ]
  const isMemoryOffInOffer = offOfferTools.has('memory')
  const sharedMemory = await loadSharedMemoryForChat({
    db,
    userId,
    projectId: isMemoryOffInOffer ? null : chat.projectId,
    policy: await useOrganizationPolicy(event, chat.organizationId),
    logger,
  })
  const projectInstructionsPrompt = buildProjectSystemPrompt(chat.project
    ? {
      name: chat.project.name,
      instructions: chat.project.instructions,
      memory: projectMemoryState && !isMemoryOffInOffer
        ? await resolveLegacyProjectMemory(
          projectMemoryState,
          userId,
          db,
          logger,
        )
        : null,
      memoryStatus: projectMemoryState?.memoryStatus,
    }
    : null)
  const projectSystemPrompt = [projectInstructionsPrompt, sharedMemory.prompt]
    .filter(Boolean)
    .join('\n\n') || null

  if (!newMessage.parts || newMessage.parts.length === 0) {
    throw createError({
      message: 'Message must include at least one part (text or file)',
      status: 400,
    })
  }

  await validateMessageFilePolicy(
    userId,
    chat.organizationId,
    newMessage.parts as UIMessage['parts'],
  )

  const isInlineContainerSend = codeExecutionFilesGate.filesActive
    && !!provider
    && CODE_EXECUTION_FILE_DELIVERY[provider.id] === 'inline'

  await assertFilesDeliverable({
    parts: newMessage.parts,
    userId,
    route: gatewayId ?? 'direct',
    providerId: provider?.id,
    modalities: model ? getModelInputModalities(model) : undefined,
    modelName: model?.name ?? userModel,
    codeExecutionFiles: codeExecutionFilesGate.filesActive,
    logger,
  })

  const ownedContextFiles = await getOwnedFilesByStorageKeys(
    userId,
    getModelContextFileStorageKeys(allMessages),
    { withProjectFiles: true },
  )
  const fileSizesByStorageKey = new Map<string, number>()
  const officeTextBytesByStorageKey = new Map<string, number>()
  const spreadsheetTextVersionsByStorageKey = new Map<string, number>()

  for (const [storageKey, file] of ownedContextFiles) {
    fileSizesByStorageKey.set(storageKey, file.size)

    if (isGoogleWorkbookMapFile(file)) {
      spreadsheetTextVersionsByStorageKey
        .set(storageKey, file.textVersion ?? WORKBOOK_MAP_TEXT_VERSION)
    }

    if (
      file.type
      && isOfficeMediaType(file.type)
      && file.textStatus === 'ready'
      && typeof file.textBytes === 'number'
    ) {
      officeTextBytesByStorageKey.set(storageKey, file.textBytes)

      if (file.type === OFFICE_MEDIA_TYPES.xlsx) {
        spreadsheetTextVersionsByStorageKey
          .set(storageKey, file.textVersion ?? 1)
      }
    }
  }

  const generatedFileStorageKeys = getModelContextGeneratedFileStorageKeys(
    allMessages,
  )
  const ownedGeneratedFiles = generatedFileStorageKeys.length > 0
    ? await getOwnedFilesByStorageKeys(
      userId,
      generatedFileStorageKeys,
      { withProjectFiles: true },
    )
    : new Map<string, OwnedFile>()
  const generatedFilesByStorageKey = new Map<
    string,
    { id: string, name: string }
  >()

  for (const [storageKey, file] of ownedGeneratedFiles) {
    if (file.source === 'assistant' && file.name) {
      generatedFilesByStorageKey.set(storageKey, {
        id: file.id,
        name: file.name,
      })
    }
  }

  const {
    messages: modelContextMessages,
    omittedFiles,
    structureOnlyFiles,
  } = buildModelContextMessages(allMessages, {
    generatedFilesByStorageKey,
    fileSizesByStorageKey,
    officeTextBytesByStorageKey,
    spreadsheetTextVersionsByStorageKey,
    canCarryMediaType: model
      ? createCarriedMediaTypePredicate(getModelInputModalities(model))
      : undefined,
  })

  const {
    messages: messagesForAI,
    missingFiles,
    unsupportedFiles = [],
  } = await convertFilesForAI(modelContextMessages, {
    container: codeExecutionFilesGate.filesActive && provider
      ? { providerId: provider.id, messageId: newMessage.id }
      : undefined,
    structureOnlyFiles,
  })

  assertOnlyDeliverableFileParts(messagesForAI, {
    inlineContainerFiles: isInlineContainerSend,
  })

  logger.set({
    filesCount: newMessage.parts.filter(part => part.type === 'file').length,
    carriedFilesCount: countCarriedFileParts(modelContextMessages),
    omittedContextFilesCount: omittedFiles.length,
    missingFilesCount: missingFiles.length,
    attributes: {
      files: { unsupportedCount: unsupportedFiles.length },
    },
  })

  const autoWebSearch = await autoWebSearchRun.resolution
  const autoWebSearchOutcome: AutoWebSearchOutcome | undefined
    = autoWebSearch.outcome ?? undefined
  const autoWebSearchChosenTools = firstUserMessage
    ? defaultTools
    : sendBody.tools
  const autoWebSearchProvider: MessageUsage['autoWebSearchProvider']
    = autoWebSearchChosenTools.includes('web_search_brave')
      ? 'brave'
      : autoWebSearchChosenTools.includes('web_search_exa')
        ? 'exa'
        : 'native'
  const selectedTools = autoWebSearch.tools
  const selectedBraveSearch = selectedTools.includes('web_search_brave')
  const selectedExaSearch = selectedTools.includes('web_search_exa')

  if (!selectedBraveSearch) {
    braveKey = null
  }

  if (!selectedExaSearch) {
    exaKey = null
  }

  if (
    !holdsGoogleData
    && firstUserMessage
    && firstMessageDecisionKey
    && !isFirstMessageDecided
  ) {
    await recordFirstMessageAutoWebSearchDecision({
      db,
      kv: autoWebSearchKv,
      key: firstMessageDecisionKey,
      messageRowId: firstUserMessage.id,
      persistedTools: firstUserMessage.tools || [],
      resolution: autoWebSearch,
    })
  }

  const codeExecutionGate = await resolveSendCodeExecutionGate(selectedTools)
  const requestedTools: ModelTool[] = isResume
    ? codeExecutionGate.tools.filter((requestedTool) => {
      return requestedTool !== 'image_generation'
    })
    : codeExecutionGate.tools

  logger.set({ tools: requestedTools })

  if (
    !isResume
    && newMessage.role === 'user'
    && (
      chatHasAwaitingApproval(chat.messages)
      || canContinueToolRound(chat.messages.at(-1)?.parts)
    )
  ) {
    await expirePendingToolApprovals(chat.id, logger)
  }

  const voiceCall = isResume
    ? null
    : await resolveSendVoiceCall({
      db,
      userId,
      chat,
      voiceCallId: sendBody.voiceCallId,
      logger,
    })
  const resumedVoiceCallId = isResume
    ? chat.messages.findLast(message => message.role === 'user')?.voiceCallId
    : null
  const isSpokenReply = voiceCall !== null || Boolean(resumedVoiceCallId)
  const listeningCall = voiceCall ?? await findOpenVoiceCall(
    db,
    userId,
    resumedVoiceCallId,
  )

  const voiceRecipient = listeningCall
    ? await readVoiceCallRecipient(db, listeningCall)
    : null

  if (voiceRecipient) {
    await assertGoogleDataRecipient({
      holdsGoogleData,
      db,
      scope: keyScope,
      recipient: voiceRecipient,
      gatewaySafeguardsSent: false,
      site: 'voice-chat-send',
      isVoiceChat: true,
      continuation: isResume,
      logger,
    })
  }

  const spokenReplyInstruction = isSpokenReply
    ? SPOKEN_REPLY_INSTRUCTION
    : null
  const spokenQuestionIds = listSpokenQuestionIds({
    messages: chat.messages,
    spokenMessageId: voiceCall ? newMessage.id : null,
  })

  if (!isResume && newMessage.role === 'user') {
    await persistUserMessage({
      db,
      event,
      logger,
      userId,
      chat: {
        id: chat.id,
        projectId: chat.projectId,
        messages: chat.messages,
      },
      previousMessages,
      newMessage: {
        id: newMessage.id,
        parts: newMessage.parts as UIMessage['parts'],
      },
      tools: requestedTools,
      reasoning: reasoningLevel,
      voiceInput: 'voiceInput' in body.data ? body.data.voiceInput : undefined,
      voiceCallId: voiceCall?.id,
    })
  }

  if (model?.research) {
    throw createError({
      message: 'This model only runs deep research.',
      status: 400,
      why: 'Deep research models cannot serve normal streaming chat.',
      fix: 'Send this message through the deep research flow instead.',
    })
  }

  let modelId: string
  let modelProviderId: string | undefined
  let telemetryProviderId: string
  let errorProviderId: SupportedProviderId | GatewayId | undefined

  if (gatewayId) {
    modelId = userModel
    modelProviderId = modelId.split('/')[0]
    telemetryProviderId = keyProviderIdForGateway(gatewayId)
    errorProviderId = gatewayId
  } else if (provider && model) {
    modelId = model.id
    modelProviderId = provider.id
    telemetryProviderId = provider.id
    errorProviderId = toSupportedProviderId(provider.id)
  } else {
    throw createError({
      message: 'Current model is not supported by any provider. Please select a different model.',
      status: 400,
    })
  }

  const isAnthropicRoute = modelProviderId?.replace(/^~/, '') === 'anthropic'
  const gatewayTelemetryAttributes = gatewayId
    ? {
      attributes: {
        chat: {
          gateway: gatewayId,
          gatewayProvider: modelProviderId,
          gatewayModel: modelId,
        },
      },
    }
    : {}

  // Nuxt/Nitro emits the parent request wide event the moment this handler
  // returns the streaming Response — BEFORE the AI stream finishes — so the
  // `ai.{tokens, cost, ...}` we capture in streamText's `onEnd` would land on
  // an already-sealed event and be dropped. We accumulate those metrics on a
  // dedicated `aiLogger` (linked to the parent via `_parentRequestId`) and
  // `emit()` it after the stream completes.
  //
  // Token usage + cost are captured natively from `onEnd` (see below): AI SDK
  // v7 dropped the `bindTelemetryIntegration` export that `evlog/ai`'s
  // `createAILogger`/`createEvlogIntegration` depend on, so the evlog/ai
  // middleware is not usable here until evlog ships a v7-compatible build.
  const parentRequestId = logger.getContext().requestId as string | undefined
  // Required on Cloudflare Workers — without this, the Axiom drain `fetch()`
  // initiated by `aiLogger.emit()` (running after the Response body finishes)
  // gets canceled when the Worker deallocates. waitUntil() asks the runtime
  // to keep the Worker alive until the drain HTTP request resolves. This is
  // the same path evlog's own Nitro plugin uses for the request logger.
  type WaitUntilCtx = {
    cloudflare?: {
      context?: {
        waitUntil?: (promise: Promise<unknown>) => void
      }
    }
  }

  const cfCtx = (event.context as WaitUntilCtx | undefined)?.cloudflare?.context
  const aiStreamPath = getRequestURL(event).pathname

  if (!isResume && cfCtx?.waitUntil) {
    cfCtx.waitUntil(trackFirstSendAttempt({
      userId,
      providerId: telemetryProviderId,
      path: aiStreamPath,
      parentRequestId,
      waitUntil: cfCtx.waitUntil.bind(cfCtx),
    }))
  }
  const aiLogger = createRequestLogger({
    method: 'POST',
    path: aiStreamPath,
    waitUntil: cfCtx?.waitUntil?.bind(cfCtx),
  })

  aiLogger.set({
    operation: 'ai-stream',
    service: 'app',
    feature: 'chat',
    _parentRequestId: parentRequestId,
    chatId: chat.id,
    userId,
    modelId,
    providerId: telemetryProviderId,
    reasoning: reasoningLevel,
    tools: requestedTools,
    ...gatewayTelemetryAttributes,
  })

  // Mirror Cloudflare edge metadata (colo, country, ASN, etc.) onto the
  // ai-stream event so geo-grouped queries work for AI cost too. The parent
  // request logger gets this via the evlog-request-observability plugin;
  // standalone child loggers don't inherit so we attach explicitly.
  attachCloudflareMeta(aiLogger)

  logger.set({
    providerId: telemetryProviderId,
    modelId,
    ...gatewayTelemetryAttributes,
  })

  const spaceFeatures = await resolveSendFeatures(
    event,
    [
      'artifacts',
      'artifacts.react',
      'artifacts.storage',
      'artifacts.llm-bridge',
      'documents',
      'skills',
      'skills.scripts',
      'connectors',
      'tool-approvals',
      'besidka-tools',
      'code-execution',
      'code-execution.files',
      'google.drive',
      'google.byo',
      'google.gmail',
      'google.calendar',
      'google.docs-edit',
      ...DOCUMENT_FORMATS.map(format => DOCUMENT_FEATURE_KEYS[format]),
    ],
    chat.organizationId,
    aiLogger,
  )
  const sendFeatures = withoutOffOfferFeatures(spaceFeatures, offOfferTools)
  const toolApprovalsActive = sendFeatures.isFeatureActive('tool-approvals')
  const requestedGoogleServicesOff = !isResume
    && sendBody.googleServicesOff !== undefined
    && toolApprovalsActive
    && (
      chat.organizationId !== null
      || sendFeatures.isFeatureActive('google.drive')
      || sendFeatures.isFeatureActive('google.byo')
    )
    ? await (await import('~~/server/utils/besidka-tools/chat-settings'))
      .applyRequestedGoogleServicesOff(
        db,
        userId,
        chat.id,
        sendBody.googleServicesOff,
        aiLogger,
      )
    : undefined
  const googleSendPlan = await planGoogleSendTools({
    ...(requestedGoogleServicesOff
      ? { servicesOff: requestedGoogleServicesOff }
      : {}),
    toolApprovalsActive: toolApprovalsActive && !offOfferTools.has('google'),
    googleDriveActive: sendFeatures.isFeatureActive('google.drive'),
    googleByoActive: sendFeatures.isFeatureActive('google.byo'),
    googleGmailActive: sendFeatures.isFeatureActive('google.gmail'),
    googleCalendarActive: sendFeatures.isFeatureActive('google.calendar'),
    googleDocsEditActive: sendFeatures.isFeatureActive('google.docs-edit'),
    userId,
    organizationId: chat.organizationId,
    chatPublicId: chat.id,
    gatewayId,
    holdsGoogleData,
    priorGoogleCalls: googleToolCallIdsOf(resume?.assistant.parts ?? [])
      .length,
    priorParts: resume?.assistant.parts ?? [],
    ...(chat.organizationId !== null
      || sendFeatures.isFeatureActive('google.byo')
      ? { featureState: await useFeatureContext(event) }
      : {}),
    logger: aiLogger,
  })
  const gatewayGoogleSafeguards = googleSendPlan.gatewaySafeguards
  let instance: LanguageModel
  let parsedTools: FormattedTools = {}
  let reasoningEffort: SentReasoningEffort | undefined
  let anthropicThinkingBinding: AnthropicThinkingOption | undefined
  const providerOptions: SharedV2ProviderOptions = {}
  let generatedImage: {
    modelId: string
    aspectRatio: ImageGenerationAspectRatio
  } | undefined
  let vercelGatewayClient: GatewayProvider | undefined
  let gatewayMaxOutputTokens: number | undefined
  let gatewayContextLength: number | undefined
  let gatewayCatalogMaxOutputTokens: number | undefined
  let gatewayPricing: GatewayModel['pricing'] | undefined
  let gatewayToolCall: boolean | undefined
  let gatewaySupportsReasoning: boolean | undefined
  const searchRates = resolveSearchRates(useRuntimeConfig().public)
  let codeExecutionSession: CodeExecutionSession | undefined

  try {
    if (codeExecutionGate.active && provider) {
      const earlierRunCodeFiles = runCodeRequestFileIds.length > 0
        && codeExecutionGate.filesActive
        ? await resolveRunCodeChatFiles(runCodeRequestFileIds)
        : null
      const recentRunCodeFiles = !isResume
        && codeExecutionGate.filesActive
        && canRunCodeTakeEarlierFiles({
          gatewayId,
          providerId: provider.id,
          isFilesFeatureActive: true,
        })
        ? await resolveRecentRunCodeFiles()
        : null

      if (earlierRunCodeFiles || recentRunCodeFiles) {
        aiLogger.set({
          attributes: {
            codeExecutionEarlierFiles: {
              source: earlierRunCodeFiles ? 'requested' : 'recent',
              requested: runCodeRequestFileIds.length,
              found: earlierRunCodeFiles?.files.length
                ?? recentRunCodeFiles?.length
                ?? 0,
            },
          },
        })
      }

      codeExecutionSession = await startCodeExecutionSession({
        scope: keyScope,
        provider: provider.id as CodeExecutionSession['provider'],
        filesActive: codeExecutionGate.filesActive,
        outputFilesActive: codeExecutionGate.outputFilesActive,
        newMessageParts: newMessage.parts,
        earlierFiles: earlierRunCodeFiles?.files ?? recentRunCodeFiles ?? [],
        logger: aiLogger,
      })
    }

    if (gatewayId) {
      const gatewayResult = await useGateway(
        gatewayId,
        modelKeyScope,
        modelId,
        requestedTools,
        reasoningLevel,
        logger,
        { googleDataSafeguards: gatewayGoogleSafeguards, offTools },
      )

      instance = gatewayResult.instance
      parsedTools = gatewayResult.tools
      reasoningEffort = gatewayResult.reasoning
      Object.assign(providerOptions, gatewayResult.providerOptions)
      gatewayMaxOutputTokens = gatewayResult.maxOutputTokens
      gatewayContextLength = gatewayResult.contextLength
      gatewayCatalogMaxOutputTokens = gatewayResult.catalogMaxOutputTokens
      gatewayPricing = gatewayResult.pricing
      gatewayToolCall = gatewayResult.toolCall
      gatewaySupportsReasoning = gatewayResult.supportsReasoning

      if (gatewayId === 'vercel') {
        vercelGatewayClient = gatewayResult.client
      }
    } else if (provider && model) {
      switch (provider.id) {
        case 'openai': {
          const {
            instance: openAiInstance,
            imageModel: openAiImageModel,
            imageModelId: openAiImageModelId,
            tools: openAiTools,
            providerOptions: openAiProviderOptions,
            reasoning: openAiReasoning,
          } = await useOpenAI(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
            params.data.slug,
            ...(codeExecutionSession
              ? [codeExecutionSession.uploadedFileIds]
              : []),
          )

          instance = openAiInstance
          parsedTools = openAiTools
          reasoningEffort = openAiReasoning
          Object.assign(providerOptions, {
            openai: openAiProviderOptions,
          })

          if (requestedTools.includes('image_generation')) {
            if (!openAiImageModel) {
              throw createError({
                message: 'Image generation is unavailable for this provider.',
                status: 400,
              })
            }

            const previousGeneratedImage = findPreviousGeneratedImage(
              allMessages,
            )
            const fileStorage = previousGeneratedImage
              ? useFileStorage()
              : undefined
            const imageGenerationTool = createImageGenerationTool({
              userId,
              keyScope,
              organizationId: chat.organizationId,
              provider: 'openai',
              model: openAiImageModelId,
              imageModel: openAiImageModel,
              logger: aiLogger,
              requestId: getRequestId(event),
              isGoogleDerived: isGoogleDerivedSend,
              sourceImages: getImageEditSourceImages(messagesForAI),
              previousImage: previousGeneratedImage && fileStorage
                ? {
                  name: previousGeneratedImage.filename,
                  load: () => {
                    return loadOwnedGeneratedImageDataUrl({
                      userId,
                      storageKey: previousGeneratedImage.storageKey,
                      storage: fileStorage,
                      logger: aiLogger,
                    })
                  },
                }
                : undefined,
              onGenerated: ({ aspectRatio }) => {
                generatedImage = { modelId: openAiImageModelId, aspectRatio }
              },
            })
            parsedTools = {
              tools: {
                generate_image: imageGenerationTool,
              },
              toolChoice: {
                type: 'tool',
                toolName: 'generate_image',
              },
            }
          }

          break
        }
        case 'anthropic': {
          const {
            instance: anthropicInstance,
            tools: anthropicTools,
            providerOptions: anthropicProviderOptions,
            reasoning: anthropicReasoning,
            thinkingBinding,
          } = await useAnthropic(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
          )

          instance = anthropicInstance
          parsedTools = anthropicTools
          reasoningEffort = anthropicReasoning
          anthropicThinkingBinding = thinkingBinding
          Object.assign(providerOptions, {
            anthropic: anthropicProviderOptions,
          })

          break
        }
        case 'google': {
          const {
            instance: googleInstance,
            imageModel: googleImageModel,
            imageModelId: googleImageModelId,
            tools: googleTools,
            providerOptions: googleProviderOptions,
            reasoning: googleReasoning,
          } = await useGoogle(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
          )

          instance = googleInstance
          parsedTools = googleTools
          reasoningEffort = googleReasoning
          Object.assign(providerOptions, {
            google: googleProviderOptions,
          })

          if (requestedTools.includes('image_generation')) {
            if (!googleImageModel) {
              throw createError({
                message: 'Image generation is unavailable for this provider.',
                status: 400,
              })
            }

            const imageGenerationTool = createImageGenerationTool({
              userId,
              keyScope,
              organizationId: chat.organizationId,
              provider: 'google',
              model: googleImageModelId,
              imageModel: googleImageModel,
              logger: aiLogger,
              requestId: getRequestId(event),
              isGoogleDerived: isGoogleDerivedSend,
              onGenerated: ({ aspectRatio }) => {
                generatedImage = { modelId: googleImageModelId, aspectRatio }
              },
            })
            parsedTools = {
              tools: {
                generate_image: imageGenerationTool,
              },
              toolChoice: {
                type: 'tool',
                toolName: 'generate_image',
              },
            }
          }

          break
        }
        case 'xai': {
          const {
            instance: xaiInstance,
            imageModel: xaiImageModel,
            imageModelId: xaiImageModelId,
            tools: xaiTools,
            providerOptions: xaiProviderOptions,
            reasoning: xaiReasoning,
          } = await useXai(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
            params.data.slug,
          )

          instance = xaiInstance
          parsedTools = xaiTools
          reasoningEffort = xaiReasoning
          Object.assign(providerOptions, {
            xai: xaiProviderOptions,
          })

          if (requestedTools.includes('image_generation')) {
            if (!xaiImageModel) {
              throw createError({
                message: 'Image generation is unavailable for this provider.',
                status: 400,
              })
            }

            const imageGenerationTool = createImageGenerationTool({
              userId,
              keyScope,
              organizationId: chat.organizationId,
              provider: 'xai',
              model: xaiImageModelId,
              imageModel: xaiImageModel,
              logger: aiLogger,
              requestId: getRequestId(event),
              isGoogleDerived: isGoogleDerivedSend,
              onGenerated: ({ aspectRatio }) => {
                generatedImage = { modelId: xaiImageModelId, aspectRatio }
              },
            })
            parsedTools = {
              tools: {
                generate_image: imageGenerationTool,
              },
              toolChoice: {
                type: 'tool',
                toolName: 'generate_image',
              },
            }
          }

          break
        }
        case 'deepseek': {
          const {
            instance: deepseekInstance,
            tools: deepseekTools,
            providerOptions: deepseekProviderOptions,
            reasoning: deepseekReasoning,
          } = await useDeepSeek(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
            logger,
          )

          instance = deepseekInstance
          parsedTools = deepseekTools
          reasoningEffort = deepseekReasoning
          Object.assign(providerOptions, {
            deepseek: deepseekProviderOptions,
          })

          break
        }
        case 'moonshotai': {
          const {
            instance: moonshotAiInstance,
            tools: moonshotAiTools,
            providerOptions: moonshotAiProviderOptions,
            reasoning: moonshotAiReasoning,
          } = await useMoonshotAi(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
            logger,
          )

          instance = moonshotAiInstance
          parsedTools = moonshotAiTools
          reasoningEffort = moonshotAiReasoning
          Object.assign(providerOptions, {
            moonshotai: moonshotAiProviderOptions,
          })

          break
        }
        case 'qwen': {
          const {
            instance: qwenInstance,
            tools: qwenTools,
            providerOptions: qwenProviderOptions,
            reasoning: qwenReasoning,
          } = await useQwen(
            modelKeyScope,
            model.id,
            requestedTools,
            reasoningLevel,
          )

          instance = qwenInstance
          parsedTools = qwenTools
          reasoningEffort = qwenReasoning
          Object.assign(providerOptions, {
            qwen: qwenProviderOptions,
          })

          break
        }
        default:
          throw createError({
            message: 'Unsupported provider',
            status: 400,
          })
      }
    } else {
      throw createError({
        message: 'Unsupported provider',
        status: 400,
      })
    }
  } catch (exception) {
    await codeExecutionSession?.tracker.cleanup()

    const chatError = normalizeChatError({
      error: exception,
      event,
      providerId: errorProviderId,
      keyOwner,
    })

    logger.set({
      message: chatError.message,
      stage: 'prepare-provider',
      errorCode: chatError.code,
      providerStatus: chatError.status,
      providerRequestId: chatError.providerRequestId,
      errorMessage: chatError.why,
    })
    emitChatErrorLog({
      chatError,
      event,
      stage: 'prepare-provider',
      userId,
      chatId: chat.id,
      projectId: chat.projectId,
      modelId,
      reasoning: reasoningLevel,
      tools: requestedTools,
    })

    return new Response(JSON.stringify(chatError), {
      status: chatError.status || 500,
      headers: {
        'content-type': 'application/json',
      },
    })
  }

  const reasoningControlState = gatewayId
    ? getGatewayReasoningControlState(gatewayId, gatewaySupportsReasoning)
    : getReasoningControlState(model)
  const sendReasoning = shouldSendReasoning(
    reasoningLevel,
    reasoningControlState,
  )

  if (
    gatewayId
    && (selectedBraveSearch || selectedExaSearch)
    && gatewayToolCall !== true
  ) {
    await codeExecutionSession?.tracker.cleanup()

    throw createError({
      message: 'The selected model does not support the requested tool.',
      status: 400,
      why: `${modelId} does not support tool calling.`,
      fix: 'Choose a tool-calling model, or use the model\'s built-in web search.',
    })
  }

  const externalSearchProvider: ExternalSearchProviderId | undefined
    = requestedTools.includes('web_search_brave')
      ? 'brave'
      : requestedTools.includes('web_search_exa')
        ? 'exa'
        : undefined

  const usesGoogleSearch = errorProviderId === 'google'
    && requestedTools.includes('web_search')
    && !modelId.startsWith(GEMINI_2_5_MODEL_PREFIX)

  const externalSearchBudget = createExternalSearchBudget()
  const externalSearchScreener = externalSearchProvider
    ? await resolveExternalSearchScreener({
      db,
      scope: keyScope,
      logger: aiLogger,
    })
    : null

  if (externalSearchProvider === 'brave' && braveKey) {
    const { tools: braveTools } = meterSearchTools(
      await getBraveWebSearchTools(
        await braveKey.decrypt(),
        externalSearchBudget,
        aiLogger,
        externalSearchScreener,
      ),
      { scope: keyScope, key: braveKey },
    )

    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...braveTools },
    }
  }

  if (externalSearchProvider === 'exa' && exaKey) {
    const { tools: exaTools } = meterSearchTools(
      await getExaWebSearchTools(
        await exaKey.decrypt(),
        exaSearchLevel,
        externalSearchBudget,
        aiLogger,
        externalSearchScreener,
      ),
      { scope: keyScope, key: exaKey, exaSearchLevel },
    )

    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...exaTools },
    }
  }

  const hasProviderToolGroup = Object.keys(parsedTools.tools ?? {}).length > 0
  const hasDeepSeekWebSearch = !gatewayId
    && telemetryProviderId === 'deepseek'
    && !!parsedTools.tools?.web_search

  const supportsChatSearchToolCalling = gatewayId
    ? gatewayToolCall === true
    : model?.toolCall === true
  const usesOpenRouterWebPlugin = gatewayId === 'openrouter'
    && requestedTools.includes('web_search')
  const [storedMemorySettings, loadedWebSearchMode] = await Promise.all([
    loadMemorySettingsFailClosed(db, userId, aiLogger),
    toolApprovalsActive
    && (sendsWebSearch(parsedTools.tools) || usesOpenRouterWebPlugin)
      ? loadWebSearchPrivateReadMode(userId, db)
      : WEB_SEARCH_PRIVATE_READ_DEFAULT_MODE,
  ])
  const memorySettings = resolveChatMemorySettings(
    isMemoryOffInOffer
      ? { ...storedMemorySettings, memoryEnabled: false }
      : storedMemorySettings,
    await useOrganizationPolicy(event, chat.organizationId),
  )
  const useAccountMemory = projectMemoryState?.useAccountMemory ?? null
  const toolCallingAllowed = !parsedTools.toolChoice
    && !parsedTools.exclusiveNativeWebSearch
    && !requestedTools.includes('image_generation')
    && supportsChatSearchToolCalling
  const chatSearchToolsRegistered = isChatSearchToolEnabled(memorySettings)
    && toolCallingAllowed
  const memoryToolsRegistered = isMemoryToolsEnabled(memorySettings)
    && toolCallingAllowed

  let webSearchPrivateReadMode: ToolPermissionMode = loadedWebSearchMode

  const approvedToolResults: ApprovedToolResult[] = []
  const toolApprovalSend = createSendToolApproval({
    state: resume?.loaded.state ?? createApprovalState(),
    priorChatGrantRuns: countChatGrantRuns(resume?.assistant.parts ?? []),
    priorAlwaysGrantRuns: countGrantRuns(
      resume?.assistant.parts ?? [],
      'always',
    ),
    webSearchPrivateReadMode: () => webSearchPrivateReadMode,
    asksForEveryWrite: sharedMemory.isByColleagues
      || holdsWorkOfColleagues(chat.project, userId),
  })

  sendHoldsGoogleTaint = () => toolApprovalSend.state.taint.has('google')

  const untrustedContentGuard = createUntrustedContentGuard(
    toolApprovalSend.state,
  )

  const ensureGoogleDataFlag = createGoogleDataFlagger({
    db,
    chatPublicId: chat.id,
    isAlreadyFlagged: () => holdsGoogleData,
    logger: aiLogger,
  })
  const chatSearchBudget = chatSearchToolsRegistered || memoryToolsRegistered
    ? createChatSearchBudget(toolApprovalSend.state)
    : undefined
  const resolveRerankModel = holdsGoogleData
    ? disabledRerankModelResolver
    : withGoogleTaintRerankStop(
      createJevRerankModelResolver({
        db,
        scope: keyScope,
        logger: aiLogger,
      }),
      sendHoldsGoogleTaint,
    )

  if (chatSearchBudget && chatSearchToolsRegistered) {
    const { tools: chatSearchTools } = getChatSearchTools({
      db,
      userId,
      organizationId: chat.organizationId,
      currentChatId: chat.id,
      ...(chat.projectId && useAccountMemory === false
        ? { projectId: chat.projectId }
        : {}),
      budget: chatSearchBudget,
      resolveRerankModel,
      logger: aiLogger,
    })

    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...chatSearchTools },
    }
  }

  const userMessageText = readUserMessageText(newMessage.parts)
  const pastChatPreRetrievalRun: Promise<PastChatPreRetrieval | null>
    = !isResume
      && !holdsGoogleData
      && isChatSearchToolEnabled(memorySettings)
      && !toolCallingAllowed
      && userMessageText !== null
      ? resolvePastChatPreRetrieval({
        db,
        userId,
        organizationId: chat.organizationId,
        keyScope,
        currentChatId: chat.id,
        ...(chat.projectId && useAccountMemory === false
          ? { projectId: chat.projectId }
          : {}),
        message: userMessageText,
        earlierMessages: messagesForAI.filter((message) => {
          return message.id !== newMessage.id
        }),
        userMessageId: newMessage.id,
        resolveRerankModel,
        tokenFamily: resolveKnowledgeTokenFamily({
          providerId: telemetryProviderId,
          modelId,
          gateway: !!gatewayId,
        }),
        logger: aiLogger,
      })
      : Promise.resolve(null)
  const projectMemoryDisabled = projectMemoryState?.memoryStatus
    === 'disabled'

  const storedMemoryModes = chatSearchBudget
    && memoryToolsRegistered
    && userMessageText !== null
    ? await loadMemoryToolPermissionModes(userId, db)
    : undefined
  const memoryPermissionModes = storedMemoryModes && !toolApprovalsActive
    ? {
      memory_write: storedMemoryModes.memory_write === 'allow'
        ? 'ask' as const
        : storedMemoryModes.memory_write,
      memory_forget: storedMemoryModes.memory_forget,
    }
    : storedMemoryModes

  if (chatSearchBudget && memoryToolsRegistered) {
    const { tools: memoryTools } = getMemoryTools({
      db,
      userId,
      organizationId: chat.organizationId,
      chatId: chat.id,
      projectId: chat.projectId,
      projectDisabled: projectMemoryDisabled,
      useAccountMemory,
      sourceMessageId: newMessage.id,
      userMessageText,
      allowsWrite: () => !isGoogleDerivedSend(),
      budget: chatSearchBudget,
      ...(memoryPermissionModes
        ? { permissionModes: memoryPermissionModes }
        : {}),
      ...(toolApprovalsActive
        ? {
          isApprovedByUser: toolApprovalSend.isApprovedByUser,
          consumeClearedMemoryCall: toolApprovalSend.consumeClearedMemoryCall,
          asksForApproval: true,
        }
        : {}),
      logger: aiLogger,
    })

    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...memoryTools },
    }
  }

  const memoryInstructions = await buildMemoryInstructions({
    db,
    userId,
    spaceId: chat.organizationId,
    projectId: chat.projectId,
    projectMemoryDisabled,
    useAccountMemory,
    settings: memorySettings,
    hasMemoryTools: memoryToolsRegistered,
    tokenFamily: resolveKnowledgeTokenFamily({
      providerId: telemetryProviderId,
      modelId,
      gateway: !!gatewayId,
    }),
    logger: aiLogger,
  })

  const assistantMessagePublicId = resume?.owner.messagePublicId ?? ulid()
  const artifactsActive = sendFeatures.isFeatureActive('artifacts')
  const documentsActive = sendFeatures.isFeatureActive('documents')
  const attachedArtifactIds = collectArtifactAttachments(allMessages)
    .map(attachment => attachment.artifactId)
  const documentPermissions = toolApprovalsActive
    && toolCallingAllowed
    && (artifactsActive || documentsActive)
    ? await loadDocumentPermissions(userId, db)
    : null
  const blockedPermissions = documentPermissions
    ? listBlockedDocumentPermissions(documentPermissions)
      .filter((name) => {
        return name === 'native__write_artifacts'
          ? artifactsActive
          : documentsActive
      })
    : []
  const viewsImages = documentsActive
    && toolCallingAllowed
    && !blockedPermissions.includes('native__read_documents')
    && canForwardConnectorImages({
      gatewayId,
      providerId: provider?.id,
      inputModalities: model ? getModelInputModalities(model) : null,
    })
  const requestImages = createRequestImageCounter()
  const keptViewedImages = viewsImages && resume
    ? await loadKeptViewedImages({
      db,
      userId,
      organizationId: chat.organizationId,
      parts: resume.assistant.parts,
      isGoogleDerived: isGoogleDerivedSend,
      logger: aiLogger,
    })
    : null
  const artifactTools = (artifactsActive || documentsActive)
    && toolCallingAllowed
    ? await getCapabilityTools({
      userId,
      organizationId: chat.organizationId,
      chatId: chat.id,
      db,
      kv: useKV(),
      model,
      modelId,
      assistantMessageId: assistantMessagePublicId,
      attachedArtifactIds,
      logger: aiLogger,
      isFeatureActive: sendFeatures.isFeatureActive,
      isGoogleDerived: isGoogleDerivedSend,
      forwardsImages: viewsImages,
      requestImages,
      blockedPermissions,
      ...(keptViewedImages
        ? { reservedViewedImages: keptViewedImages.usage }
        : {}),
    })
    : {}
  const artifactToolsRegistered = Object.keys(artifactTools)
    .some(isArtifactToolName)
  const canCreateDocuments = DOCUMENT_TOOL_NAME in artifactTools
  const canReadDocuments = DOCUMENT_READ_TOOL_NAME in artifactTools
  const documentToolsRegistered = canCreateDocuments || canReadDocuments
  const documentsContextLine = [
    documentToolsRegistered
      ? await buildDocumentsContextLine(db, {
        userId,
        chatId: chat.id,
        blockedPermissions,
      })
      : '',
    buildBlockedDocumentToolsLine(blockedPermissions),
  ].filter(Boolean).join('\n\n')
  const allowedArtifactKinds = getAllowedArtifactKinds(
    sendFeatures.isFeatureActive,
  )
  const artifactInstructions = artifactToolsRegistered
    ? buildArtifactInstructions(allowedArtifactKinds, {
      storage: sendFeatures.isFeatureActive('artifacts.storage'),
      modelBridge: sendFeatures.isFeatureActive('artifacts.llm-bridge'),
    })
    : null
  const artifactContextBlock = artifactsActive
    ? await buildArtifactContextBlock({
      db,
      storage: useArtifactBlobStore(),
      userId,
      organizationId: chat.organizationId,
      chatId: chat.id,
      artifactIds: collectReferencedArtifactIds(chat.messages),
      attachedArtifactIds,
      logger: aiLogger,
    })
    : null

  aiLogger.set({
    attributes: {
      artifacts: {
        registered: artifactToolsRegistered,
        kinds: artifactToolsRegistered ? allowedArtifactKinds : [],
        contextChars: artifactContextBlock?.length ?? 0,
      },
    },
  })

  const skillsSend = await prepareSkillsForSend({
    db,
    getBucket: () => useFileStorage(),
    userId,
    projectId: ownProjectId,
    isSkillsActive: sendFeatures.isFeatureActive('skills'),
    isToolCallingAllowed: toolCallingAllowed,
    family: resolveKnowledgeTokenFamily({
      providerId: telemetryProviderId,
      modelId,
      gateway: !!gatewayId,
    }),
    storedMessages: chat.messages,
    newMessageParts: newMessage.parts,
    userMessageText,
    isStoredUserMessage,
    preloadedInvocation: preloadedSkillInvocation,
    jevSelection: await skillSelectionRun,
    preloadedCatalogSkills: skillSelectionPlan?.catalogSkills,
    builtinSkills,
    isCodeExecutionActive: codeExecutionGate.active,
    guard: untrustedContentGuard,
    logger: aiLogger,
  })

  const skillScriptsRun = await prepareSkillScriptsForSend({
    db,
    getBucket: () => useFileStorage(),
    userId,
    chatPublicId: chat.id,
    candidateSkillIds: skillsSend.scriptCandidateSkillIds,
    isFeatureActive: keyOwner !== 'site'
      && sendFeatures.isFeatureActive('skills.scripts'),
    isApprovalsActive: toolApprovalsActive,
    isToolCallingAllowed: toolCallingAllowed,
    isDirectAnthropic: !gatewayId && provider?.id === 'anthropic',
    isCodeExecutionActive: codeExecutionGate.active,
    apiKey: codeExecutionSession?.apiKey ?? null,
    keyOrganizationId: keyOwner === 'organization'
      ? chat.organizationId
      : null,
    logger: aiLogger,
  })
  let skillScriptsAttachment: SkillScriptsAttachment | null
    = skillScriptsRun.gate.isGrantMatched
      ? await skillScriptsRun.attach({ isApproved: false })
      : null
  const skillsInstructionBlock = [
    skillsSend.instructionBlock,
    skillScriptsRun.gate.isActive
      ? buildSkillScriptsInstruction({
        skillNames: skillScriptsRun.gate.skillNames,
        isAttached: skillScriptsAttachment?.container != null,
        hasFailed: skillScriptsAttachment?.failed === true,
      })
      : null,
  ].filter(Boolean).join('\n\n') || null

  const isFreeSend = keyOwner === 'site'
  const fullSendModel: KnowledgeSendModel = gatewayId
    ? {
      providerId: telemetryProviderId,
      modelId,
      gateway: true,
      contextWindow: gatewayContextLength,
      maxOutputTokens: gatewayCatalogMaxOutputTokens,
      inputModalities: null,
    }
    : {
      providerId: telemetryProviderId,
      modelId,
      gateway: false,
      contextWindow: resolvePlanningWindow({
        contextWindow: model?.contextLength,
        maxInputTokens: model?.maxInputTokens,
        reservedOutputTokens: computeReservedOutputTokens(
          model?.maxOutputTokens,
        ),
      }),
      maxOutputTokens: model?.maxOutputTokens,
      inputModalities: model ? getModelInputModalities(model) : null,
    }
  const knowledgeSendModel = isFreeSend
    ? toFreeSendModel(fullSendModel)
    : fullSendModel
  const chatInstructions = buildChatInstructions({
    projectSystemPrompt,
    requestedTools,
    gatewayId,
    shouldNudgeNativeSearch: shouldNudgeNativeWebSearch(
      requestedTools,
      parsedTools,
    ),
    hasDeepSeekWebSearch,
    hasChatSearchTools: chatSearchToolsRegistered,
    memoryInstructions,
    artifactInstructions,
    documentsContextLine,
    canCreateDocuments,
    skillsInstructionBlock,
    codeExecutionInputNames: codeExecutionSession?.uploadedFileNames,
    spokenReplyInstruction,
    currentDateInstruction,
  })
  const baseInstructions = [chatInstructions, artifactContextBlock]
    .filter(Boolean).join('\n\n') || undefined
  const toolGroupCount = [
    hasProviderToolGroup,
    chatSearchToolsRegistered,
    memoryToolsRegistered,
    toolCallingAllowed,
    artifactToolsRegistered,
    documentToolsRegistered,
  ].filter(Boolean).length
  const knowledgeData = await loadSendKnowledgeData(
    knowledgeProject,
    aiLogger,
  )
  const {
    messages: historyForModel,
    omittedMessages: omittedHistoryMessages,
  } = fitSendHistory({
    messagesForAI,
    model: knowledgeSendModel,
    chatInstructions,
    artifactContextBlock,
    toolGroupCount,
    knowledgeReserveTokens: resolveKnowledgeReserveTokens(
      knowledgeProject,
      knowledgeData,
      knowledgeSendModel,
    ),
    resumedParts: resume?.assistant.parts ?? null,
    fileSizesByStorageKey,
    isFreeSend,
    logger: aiLogger,
  })
  const omittedContextFiles = [
    ...listFilesOfOmittedHistory({
      modelContextMessages,
      messagesForAI,
      historyForModel,
    }),
    ...omittedFiles,
  ]
  const knowledge = await resolveSendKnowledge({
    knowledgeData,
    model: knowledgeSendModel,
    toolsAllowed: toolCallingAllowed,
    newMessageParts: newMessage.parts as UIMessage['parts'],
    chatMessages: chat.messages,
    earlierMessages: historyForModel.filter((message) => {
      return message.id !== newMessage.id
    }),
    isHistoryCut: omittedHistoryMessages > 0,
    fileSizesByStorageKey,
    baseInstructions,
    toolGroupCount,
    userMessageText: isResume ? null : userMessageText,
    newMessageId: newMessage.id,
    resolveRerankModel,
    scheduleBackgroundWork: cfCtx?.waitUntil?.bind(cfCtx),
    logger: aiLogger,
  })
  const pastChatPreRetrieval = await pastChatPreRetrievalRun
  const knowledgeContext = knowledge?.context ?? null
  const knowledgeToolsRegistered = knowledgeContext?.registerTools === true

  const presetContent: PresetUntrustedContent = {
    requestedTools,
    holdsUntrustedKnowledge: !!knowledgeContext
      && holdsUntrustedKnowledge(knowledgeContext),
    holdsArtifactContext: artifactContextBlock !== null,
    holdsSkillText: skillsSend.holdsSkillText,
    holdsPastChatExcerpts: pastChatPreRetrieval !== null,
  }

  presetUntrustedContent(toolApprovalSend.state, presetContent)

  if (toolApprovalsActive && (!isResume || resume?.round)) {
    presetApprovalTaint(toolApprovalSend.state, {
      ...presetContent,
      isBranchedFromShare: Boolean(chat.branchedFromShareSlug),
      holdsUserAttachments: newMessage.parts.some((part) => {
        return part.type === 'file'
      }),
      holdsBesidkaToolHistory: chat.messages.some((message) => {
        return hasBesidkaToolResult(message.parts)
      }),
      holdsGoogleData,
      holdsGoogleToolContent,
    })
  } else if (holdsGoogleToolContent) {
    recordGoogleToolContent(toolApprovalSend.state)
  }

  const knowledgeSystemBlock = knowledgeContext?.systemBlock
    && toolApprovalsActive
    ? withMemoryApprovalNotice(knowledgeContext.systemBlock)
    : knowledgeContext?.systemBlock ?? null

  if (knowledgeContext && knowledgeToolsRegistered) {
    const { tools: knowledgeTools } = getKnowledgeTools({
      getSearcher: knowledgeContext.getSearcher,
      budget: createKnowledgeBudget(),
      resolveRerankModel,
      logger: aiLogger,
    })

    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...knowledgeTools },
    }
  }

  if (artifactToolsRegistered || documentToolsRegistered) {
    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...artifactTools },
    }
  }

  if (skillsSend.toolsRegistered) {
    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...skillsSend.tools },
    }
  }

  if (Object.keys(skillScriptsRun.gate.tools).length > 0) {
    parsedTools = {
      ...parsedTools,
      tools: { ...parsedTools.tools, ...skillScriptsRun.gate.tools },
    }
  }

  const resumeAnswersRunCodeRequest = resume?.loaded.answers.some((answer) => {
    return isRunCodeRequestToolName(answer.record.toolName)
  }) === true
  const canRunCodeRequestBeOffered = !codeExecutionGate.active
    && keyOwner !== 'site'
    && canOfferRunCodeRequest({
      isCodeExecutionActive: sendFeatures.isFeatureActive('code-execution'),
      isToolApprovalsActive: toolApprovalsActive,
      isToolCallingAllowed: toolCallingAllowed,
      gatewayId,
      providerId: provider?.id,
      modelId: model?.id,
      modelTools: model?.tools,
      requestedTools,
      holdsGoogleToolContent,
      mode: RUN_CODE_REQUEST_DEFAULT_MODE,
    })
  const runCodeRequestMode = canRunCodeRequestBeOffered
    ? await loadUserRunCodeMode()
    : null
  const isLastToolRound = (
    resume?.round ?? readLastToolRound(resume?.assistant.parts ?? []) + 1
  ) >= TOOL_ROUNDS_PER_MESSAGE
  const isRunCodeRequestOffered = runCodeRequestMode !== null
    && runCodeRequestMode !== 'blocked'
    && !(runCodeRequestMode === 'allow' && isLastToolRound)
  const isRunCodeRequestRegistered = isRunCodeRequestOffered
    || (toolApprovalsActive && resumeAnswersRunCodeRequest)
  const imageRequestInstruction = buildImageRequestInstruction({
    isImageGenerationOn: codeExecutionGate.tools.includes('image_generation'),
    imageGenerationSupport: offTools.has('image-generation')
      ? 'off'
      : offOfferTools.has('image-generation')
        ? 'not-paid'
        : gatewayId
          ? 'unknown'
          : (model?.tools ?? []).includes('image_generation')
            ? 'yes'
            : 'no',
    isRunCodeOn: requestedTools.includes('code_execution'),
    canRequestRunCode: isRunCodeRequestOffered,
    canCreateSvgArtifact: artifactToolsRegistered
      && allowedArtifactKinds.includes('svg'),
  })
  let didRequestRunCode = false
  const canRunCodeShareEarlierFiles = isRunCodeRequestRegistered
    && canRunCodeTakeEarlierFiles({
      gatewayId,
      providerId: provider?.id,
      isFilesFeatureActive: sendFeatures.isFeatureActive(
        'code-execution.files',
      ),
    })

  const runCodeCurrentParts = newMessage.parts

  async function resolveFittingRunCodeFiles(fileIds: string[]) {
    const resolved = await resolveRunCodeChatFiles(fileIds)
    const fitted = await fitEarlierRunCodeFiles({
      userId,
      newMessageParts: runCodeCurrentParts,
      earlier: resolved.files,
    })

    return {
      names: fitted.fitting.map(file => file.name),
      leftOutNames: fitted.leftOut.map(file => file.name),
      notFoundIds: resolved.notFoundIds,
    }
  }

  if (isRunCodeRequestRegistered) {
    parsedTools = {
      ...parsedTools,
      tools: {
        ...parsedTools.tools,
        ...createRunCodeRequestTool({
          isRunCodeOn: codeExecutionGate.active,
          isUnavailable: () => {
            return holdsGoogleToolContent
              || toolApprovalSend.state.googleToolContent
              || (isRunCodeResume && !codeExecutionGate.active)
          },
          onRun: async () => {
            if (!codeExecutionGate.active) {
              didRequestRunCode = true
            }
          },
          resolveFiles: canRunCodeShareEarlierFiles
            ? async (fileIds) => {
              const resolved = await resolveFittingRunCodeFiles(fileIds)

              return {
                names: resolved.names,
                notFoundIds: resolved.notFoundIds,
                leftOutNames: resolved.leftOutNames,
              }
            }
            : undefined,
        }),
      },
    }
  }

  const runCodeSaveBridge = codeExecutionSession?.provider === 'anthropic'
    && codeExecutionSession.outputFilesActive
    && toolCallingAllowed
    ? createRunCodeSaveBridge()
    : null

  if (runCodeSaveBridge) {
    parsedTools = {
      ...parsedTools,
      tools: {
        ...parsedTools.tools,
        ...createSaveRunCodeFilesTool({ bridge: runCodeSaveBridge }),
      },
    }
  }

  aiLogger.set({
    attributes: {
      runCodeRequest: {
        offered: isRunCodeRequestOffered,
        mode: runCodeRequestMode,
        resume: isRunCodeResume,
      },
    },
  })

  const connectorNotices: string[] = offOfferTools.has('connectors')
    && spaceFeatures.isFeatureActive('connectors')
    && !isResume
    && sendBody.connectorIds?.length
    ? ['Connectors do not work with this free model.']
    : []
  const consentConnectors: ConnectorConsentItem[] = []
  let connectorSignInTools: ToolSet = {}
  let googleToolsWithheldReason: GoogleToolsWithheldReason | null = null
  let expiredGoogleClients: readonly GoogleExpiredClient[] = []
  const hashConnectorArgs = createConnectorArgsHasher(
    useRuntimeConfig().encryptionKey,
  )
  let connectorsRun: ConnectorToolsRun | null = null
  let connectorImageSaver: ConnectorImageSaver | null = null
  let keptConnectorImages: KeptConnectorImages | null = null
  const forwardsConnectorImages = canForwardConnectorImages({
    gatewayId,
    providerId: provider?.id,
    inputModalities: model ? getModelInputModalities(model) : null,
  })
  let besidkaToolsRun: PreparedBesidkaChatTools | null = null
  let toolIndex: ToolIndex | null
  const toolIndexReserve = {
    tools: TOOL_INDEX_RESERVED_TOOLS + 1,
    bytes: TOOL_INDEX_RESERVED_BYTES,
  }
  const nativeToolCount = Object.keys(parsedTools.tools ?? {}).length
  let toolApprovalSecret: string | undefined
  let resumeDecisions: ContinuationDecision[] = []
  let resumedStoredMessage: UIMessage | null = null
  let resumeModelMessages: ModelMessage[] = []
  const approvedAuditRows = new Map<string, {
    auditCallId: number
    approval: ReturnType<typeof connectorAuditApprovalOf>
  }>()

  try {
    if (
      toolApprovalsActive
      && toolCallingAllowed
      && sendFeatures.isFeatureActive('besidka-tools')
    ) {
      besidkaToolsRun = await prepareBesidkaChatTools({
        db,
        userId,
        spaceId: chat.organizationId,
        organizationPolicy: await useOrganizationPolicy(
          event,
          chat.organizationId,
        ),
        offOfferTools,
        chatPublicId: chat.id,
        chatSlug: params.data.slug,
        siteUrl: resolveRequestPublicOrigin(event),
        requestedEnabled: isResume ? undefined : sendBody.besidkaToolsEnabled,
        existingToolCount: nativeToolCount,
        reserve: toolIndexReserve,
        consumeClearedCall: toolApprovalSend.consumeClearedCall,
        isApprovedByUser: toolApprovalSend.isApprovedByUser,
        guard: untrustedContentGuard,
        holdsGoogleData: isGoogleDerivedSend,
        onGoogleDerivedRead: () => {
          recordGoogleToolContent(toolApprovalSend.state)
        },
        logger: aiLogger,
      })

      if (Object.keys(besidkaToolsRun.tools).length > 0) {
        parsedTools = {
          ...parsedTools,
          tools: { ...parsedTools.tools, ...besidkaToolsRun.tools },
        }
      }
    }

    if (
      sendFeatures.isFeatureActive('connectors')
      && mayOfferConnectorsWithGoogleData({
        holdsGoogleData,
        toolApprovalsActive,
      })
    ) {
      const [storedStates, userConnectors] = await Promise.all([
        listChatConnectorStates(db, userId, chat.id),
        listSpaceConnectors(db, {
          organizationId: chat.organizationId,
          userId,
        }, aiLogger),
      ])
      const organizationGate = chat.organizationId === null
        ? undefined
        : await createConnectorGate(db, {
          organizationId: chat.organizationId,
          userId,
          connectorIds: userConnectors.map(connector => connector.id),
          logger: aiLogger,
        })
      const knownConnectorIds = new Set(userConnectors.map((connector) => {
        return connector.id
      }))

      if (resume && forwardsConnectorImages) {
        keptConnectorImages = await loadKeptConnectorImages({
          db,
          userId,
          chatPublicId: chat.id,
          parts: resume.assistant.parts,
          connectorTitles: new Map(userConnectors.map((connector) => {
            return [connector.slug, connector.title]
          })),
          logger: aiLogger,
        })
      }
      const offConnectorIds = (!isResume && sendBody.offConnectorIds)
        ? sendBody.offConnectorIds.filter((connectorId) => {
          return knownConnectorIds.has(connectorId)
        })
        : storedStates.offIds
      const onConnectorIds = sendBody.connectorIds ?? storedStates.onIds
      const plan = planSendConnectors({
        connectors: userConnectors.filter((connector) => {
          return !organizationGate?.refusals.has(connector.id)
        }),
        onIds: onConnectorIds,
        offIds: offConnectorIds,
      })
      const selection = plan.live
      const refusedOnConnectors = userConnectors.filter((connector) => {
        return organizationGate?.refusals.has(connector.id)
          && onConnectorIds.includes(connector.id)
          && !offConnectorIds.includes(connector.id)
      })

      if (sendBody.connectorIds && !isResume) {
        try {
          await persistChatConnectorSelection(db, {
            userId,
            chatPublicId: chat.id,
            selectedIds: [...selection.selected, ...refusedOnConnectors]
              .filter(connector => onConnectorIds.includes(connector.id))
              .map(connector => connector.id),
            connectors: userConnectors,
            ...(sendBody.offConnectorIds ? { offIds: offConnectorIds } : {}),
          })
        } catch (exception) {
          aiLogger.set({
            attributes: {
              connectors: {
                selectionPersist: 'failed',
                error: exceptionMessage(exception),
              },
            },
          })
        }
      }

      const hasConnectors = selection.selected.length > 0
        || plan.catalog.length > 0

      if (selection.selected.length > 0 && !toolCallingAllowed) {
        connectorNotices.push('Connectors are off for this message.')
      }

      if (organizationGate && toolCallingAllowed) {
        for (const { id, title } of refusedOnConnectors) {
          connectorNotices.push(`${title} was not used. ${
            getConnectorRefusalText(
              organizationGate.refusals.get(id)!,
              organizationGate.organizationName,
            )
          }.`)
        }
      }

      if (organizationGate && toolCallingAllowed) {
        connectorSignInTools = createConnectorSignInTool(
          listWaitingConnectors(organizationGate, userConnectors),
          aiLogger,
        )
      }

      if (hasConnectors && toolCallingAllowed) {
        for (const connector of selection.overCap) {
          connectorNotices.push(
            `${connector.title} was left out: a message can use at most 5 connectors.`,
          )
        }

        for (const connector of plan.requestedSkipped) {
          connectorNotices.push(
            `${connector.title} is switched off or not connected, so its tools were not used.`,
          )
        }

        connectorImageSaver = forwardsConnectorImages
          ? createConnectorImageSaver({
            db,
            userId,
            organizationId: chat.organizationId,
            chatPublicId: chat.id,
            logger: aiLogger,
          })
          : null
        connectorsRun = await getConnectorTools({
          db,
          kv: useKV(),
          userId,
          chatPublicId: chat.id,
          connectors: selection.selected,
          catalogConnectors: plan.catalog,
          optionalConnectorIds: new Set(selection.selected
            .filter((connector) => {
              return resolveConnectorToolMode(connector.toolMode)
                === 'always-on'
            })
            .map(connector => connector.id)),
          existingToolCount: nativeToolCount,
          reserve: toolIndexReserve,
          hashArgs: hashConnectorArgs,
          ...(toolApprovalsActive
            ? { consumeClearedCall: toolApprovalSend.consumeClearedCall }
            : {}),
          ...(resume
            ? {
              approvedAuditRow: (toolCallId: string | undefined) => {
                return approvedAuditRows.get(toolCallId ?? '') ?? null
              },
              callsUsedThisTurn: resume.loaded.state.counters.connectorCalls,
            }
            : {}),
          forwardImages: forwardsConnectorImages,
          requestImages,
          ...(keptConnectorImages
            ? { reservedImages: keptConnectorImages.usage }
            : {}),
          ...(connectorImageSaver ? { imageSaver: connectorImageSaver } : {}),
          guard: untrustedContentGuard,
          ...(organizationGate
            ? {
              organizationGate,
              isApprovedByUser: toolApprovalSend.isApprovedByUser,
            }
            : {}),
          logger: aiLogger,
          requestId: getRequestId(event),
        })
        connectorNotices.push(...connectorsRun.notices)
        consentConnectors.push(...connectorsRun.consentConnectors)

        if (Object.keys(connectorsRun.tools).length > 0) {
          parsedTools = {
            ...parsedTools,
            tools: { ...parsedTools.tools, ...connectorsRun.tools },
          }
        }
      }
    }

    besidkaToolsRun = fitBesidkaUpFrontTools({
      besidka: besidkaToolsRun,
      connectors: connectorsRun,
      nativeToolCount,
      reserve: toolIndexReserve,
    })
    const fixedToolList = keepsFixedToolList({ gatewayId, modelProviderId })
      ? selectFixedToolListEntries({
        entries: [
          ...besidkaToolsRun?.indexEntries ?? [],
          ...connectorsRun?.indexEntries ?? [],
        ],
        room: toolIndexRoom({
          besidka: besidkaToolsRun,
          connectors: connectorsRun,
          nativeToolCount,
          loaderToolCount: 0,
        }),
      })
      : null

    if (fixedToolList) {
      aiLogger.set({
        attributes: {
          toolIndex: {
            fixedList: true,
            fixedKept: fixedToolList.kept.length,
            fixedDropped: fixedToolList.dropped.length,
          },
        },
      })
    }

    toolIndex = fixedToolList
      ? null
      : attachToolIndex({
        besidka: besidkaToolsRun,
        connectors: connectorsRun,
        nativeToolCount,
        onConnectorOpened: (connectorId) => {
          connectorsRun?.recordOpened(connectorId)

          untrustedContentGuard.markUntrusted('connector')

          if (toolApprovalsActive) {
            toolApprovalSend.recordConnectorOpened(connectorId)
          }
        },
        logger: aiLogger,
      })

    if (toolIndex && !isResume && userMessageText) {
      prefetchToolIndexEntries(toolIndex, userMessageText, aiLogger)
    }

    if (toolIndex) {
      parsedTools = {
        ...parsedTools,
        tools: { ...parsedTools.tools, ...toolIndex.tools },
      }
    } else {
      parsedTools = {
        ...parsedTools,
        tools: withoutDeferredTools(
          parsedTools.tools,
          fixedToolList?.dropped ?? [
            ...besidkaToolsRun?.indexEntries ?? [],
            ...connectorsRun?.indexEntries ?? [],
          ],
        ),
      }
    }

    if (Object.keys(connectorSignInTools).length > 0) {
      parsedTools = {
        ...parsedTools,
        tools: { ...parsedTools.tools, ...connectorSignInTools },
      }
    }

    let isVoiceRefused = false
    const googleSend = await getGoogleSendTools({
      plan: googleSendPlan,
      holdsGoogleData,
      toolCallingAllowed,
      providerToolsStayCallable: hasUnremovableProviderTool({
        isAnthropicRoute,
        tools: parsedTools.tools,
      }),
      runCodeDeclared: declaresRunCode(parsedTools.tools),
      mayReceiveGoogleData: async () => {
        const decision = await decideGoogleDataGuard({
          db,
          scope: modelKeyScope,
          sentModelId,
          recipient: {
            providerId: provider?.id,
            gatewayId,
            modelId,
          },
          gatewaySafeguardsSent: gatewayGoogleSafeguards,
          logger: aiLogger,
        })

        if (!decision.allowed || !voiceRecipient) {
          return decision.allowed
        }

        const voiceDecision = await decideGoogleDataGuard({
          db,
          scope: keyScope,
          recipient: voiceRecipient,
          gatewaySafeguardsSent: false,
          logger: aiLogger,
        })

        isVoiceRefused = !voiceDecision.allowed

        return voiceDecision.allowed
      },
      logger: aiLogger,
    })

    googleToolsWithheldReason = isVoiceRefused && googleSend.withheldReason
      ? 'voice_may_not_receive_google_data'
      : googleSend.withheldReason
    expiredGoogleClients = toolCallingAllowed
      ? googleSendPlan.candidates.expiredClients ?? []
      : []

    parsedTools = {
      ...parsedTools,
      tools: withGoogleSendTools(parsedTools.tools, googleSend),
    }

    if (toolApprovalsActive) {
      toolApprovalSend.registerTools(
        parsedTools.tools,
        new Map([
          ...besidkaToolsRun?.approvalEntries ?? [],
          ...connectorsRun?.approvalEntries ?? [],
          ...skillScriptsRun.gate.approvalEntries,
          ...googleSend.entries,
          ...buildMemoryApprovalEntries(memoryPermissionModes)
            .filter(([toolName]) => {
              return Object.hasOwn(parsedTools.tools ?? {}, toolName)
            }),
          ...(documentPermissions
            ? buildDocumentApprovalEntries({
              db,
              userId,
              chatId: chat.id,
              permissions: documentPermissions,
              offeredToolNames: Object.keys(artifactTools),
            })
            : []),
          ...(isRunCodeRequestRegistered
            ? [[
              RUN_CODE_REQUEST_TOOL_NAME,
              buildRunCodeRequestApprovalEntry({
                mode: runCodeRequestMode ?? 'ask',
                providerId: provider?.id,
                publicConfig: useRuntimeConfig().public,
                isOrganizationKey: keyOwner === 'organization',
                resolveFileNames: canRunCodeShareEarlierFiles
                  ? async (fileIds) => {
                    const resolved = await resolveFittingRunCodeFiles(fileIds)

                    return {
                      names: resolved.names,
                      notFound: resolved.notFoundIds.length,
                      leftOut: resolved.leftOutNames.length,
                    }
                  }
                  : undefined,
              }),
            ] as const]
            : []),
        ]),
      )
      parsedTools = {
        ...parsedTools,
        tools: toolApprovalSend.guardNativeWrites(
          withGoogleDataFlag(parsedTools.tools, {
            isGoogleDerived: isGoogleDerivedSend,
            ensureFlagged: ensureGoogleDataFlag,
          }),
          createGoogleRunGate({
            db,
            kv: useKV(),
            owner: {
              userId,
              chatPublicId: chat.id,
              messagePublicId: assistantMessagePublicId,
            },
            logger: aiLogger,
          }),
        ),
      }
    }

    if (toolApprovalsActive && (isResume || toolApprovalSend.canAsk())) {
      toolApprovalSecret = await useToolApprovalSecret()
    }

    if (toolApprovalsActive) {
      parsedTools = {
        ...parsedTools,
        tools: withholdProviderTools({
          approval: toolApprovalSend,
          tools: parsedTools.tools,
          keepWhenHistoryHolds: isAnthropicRoute
            ? resume?.assistant.parts ?? []
            : null,
        }),
      }
    }

    if (resume) {
      toolIndex?.replay(resume.assistant.parts)

      const besidkaToolNames = resume.loaded.answers
        .filter(answer => answer.record.family === 'besidka')
        .map(answer => answer.record.toolName)
      const besidkaPermissionModes = besidkaToolNames.length
        ? await (await import('~~/server/utils/besidka-tools/permissions'))
          .resolveBesidkaPermissionModes(
            userId,
            besidkaToolNames,
            db,
            await useOrganizationPolicy(event, chat.organizationId),
            offOfferTools,
          )
        : undefined

      const hasMemoryAnswers = resume.loaded.answers.some((answer) => {
        return isMemoryPermissionToolName(answer.record.toolName)
      })
      const memoryReplayModes = hasMemoryAnswers
        ? memoryPermissionModes ?? await loadMemoryToolPermissionModes(
          userId,
          db,
        )
        : undefined

      resumeDecisions = decideContinuation({
        answers: resume.loaded.answers,
        entries: toolApprovalSend.entries,
        state: resume.loaded.state,
        besidkaPermissionModes,
        memoryPermissionModes: memoryReplayModes,
        googlePermissionModes: googleSend.permissionModes,
      })

      const resumedDocumentReads = canReadDocuments
        ? await loadResumedDocumentReads({
          db,
          userId,
          chatId: chat.id,
          parts: resume.assistant.parts,
          isGoogleDerived: isGoogleDerivedSend,
          logger: aiLogger,
        })
        : new Map<string, StashedResult>()

      const resumedMemoryResults = await loadResumedMemoryResults({
        db,
        userId,
        organizationId: chat.organizationId,
        projectId: chat.projectId,
        projectDisabled: projectMemoryDisabled,
        useAccountMemory,
        isMemoryOn: memoryToolsRegistered,
        parts: resume.assistant.parts,
        logger: aiLogger,
      })

      const resumedMessages = buildResumedAssistantMessages({
        messageId: resume.owner.messagePublicId,
        parts: resume.assistant.parts,
        decisions: resumeDecisions,
        ...(keptConnectorImages
          ? { shownAgain: keptConnectorImageLineIndexes(keptConnectorImages) }
          : {}),
        stashedResults: new Map([
          ...resume.stashedResults ?? [],
          ...resumedDocumentReads,
          ...resumedMemoryResults,
        ]),
      })
      const resumeHistory = buildKnowledgeAwareMessagesForModel({
        messagesForAI: withSpokenReplyReminders(
          historyForModel,
          spokenQuestionIds,
        ),
        modelProviderId,
        mediaTurns: knowledge?.mediaTurns ?? [],
        excerpts: null,
      })

      assertOnlyDeliverableFileParts(resumeHistory, {
        inlineContainerFiles: isInlineContainerSend,
      })
      resumedStoredMessage = resumedMessages.storedMessage
      resumeModelMessages = await convertToModelMessages([
        ...resumeHistory,
        resumedMessages.modelMessage,
      ])

      if (keptConnectorImages) {
        resumeModelMessages = attachKeptConnectorImages(
          resumeModelMessages,
          keptConnectorImages,
        )
      }

      if (keptViewedImages) {
        resumeModelMessages = attachKeptViewedImages(
          resumeModelMessages,
          keptViewedImages,
        )
      }

      if (resume.round) {
        resumeModelMessages = [
          ...resumeModelMessages,
          { role: 'user', content: TOOL_ROUND_CONTINUE_PROMPT },
        ]
      } else {
        assertEndsWithApprovalResponse(resumeModelMessages)
      }
    }
  } catch (exception) {
    await connectorsRun?.close()
    await codeExecutionSession?.tracker.cleanup()

    throw exception
  }

  const closeConnectorClients = async () => {
    await connectorsRun?.close()
  }

  const connectorToolsInstructionBlock = connectorsRun
    && Object.keys(connectorsRun.tools).length > 0
    ? toolApprovalsActive
      ? CONNECTOR_APPROVAL_INSTRUCTIONS
      : CONNECTOR_INSTRUCTIONS
    : null
  const hasBesidkaTools = !!besidkaToolsRun
    && Object.keys(besidkaToolsRun.tools).length > 0
  const connectorsInstructionBlock = [
    connectorToolsInstructionBlock,
    hasBesidkaTools ? besidkaToolsRun?.instructions : null,
  ].filter(Boolean).join('\n\n') || null

  const toolRound = resume?.round
    ?? readLastToolRound(resume?.assistant.parts ?? []) + 1
  const areToolRoundsActive = toolApprovalsActive
    && (
      !!connectorToolsInstructionBlock
      || hasBesidkaTools
      || isRunCodeRequestOffered
    )
  const signInSteps = Object.keys(connectorSignInTools).length > 0
    ? CONNECTOR_SIGN_IN_STEPS
    : 0
  const toolLoop = resolveToolLoop(parsedTools.tools, {
    ...(areToolRoundsActive
      ? {
        finalStepInstructions: () => {
          const { counters } = toolApprovalSend.state

          return counters.connectorCalls + counters.builtInCalls > 0
            ? toolRoundFinalInstructions(toolRound)
            : undefined
        },
      }
      : {}),
    chatSearchSteps: chatSearchBudget
      ? CHAT_SEARCH_MAX_CALLS_PER_TURN
      : 0,
    externalSearchSteps: externalSearchProvider
      ? EXTERNAL_SEARCH_MAX_TOOL_STEPS
      : 0,
    knowledgeSteps: knowledgeToolsRegistered
      ? KNOWLEDGE_LIMITS.toolCallsPerSend
      : 0,
    skillSteps: skillsSend.toolsRegistered ? SKILL_TOOL_STEPS : 0,
    connectorSteps: connectorToolsInstructionBlock
      ? CONNECTOR_STEPS_PER_TURN
      : 0,
    besidkaSteps: hasBesidkaTools ? TOOL_APPROVAL_BUILT_IN_CALLS_PER_TURN : 0,
    toolIndexSteps: toolIndex
      ? TOOL_INDEX_LOAD_STEPS
      + (connectorsRun?.catalog.length ? TOOL_INDEX_CATALOG_STEPS : 0)
      + signInSteps
      : signInSteps,
    guard: untrustedContentGuard,
  })
  const forwardedToolLoopOptions = toolLoop
    && codeExecutionSession?.provider === 'anthropic'
    ? withAnthropicContainerForwarding(toolLoop.options)
    : toolLoop?.options
  const containerToolLoopOptions = toolIndex && forwardedToolLoopOptions
    ? {
      ...forwardedToolLoopOptions,
      prepareStep: toolIndex.withActivation({
        base: forwardedToolLoopOptions.prepareStep,
        toolNames: Object.keys(parsedTools.tools ?? {}),
      }),
    }
    : forwardedToolLoopOptions
  const guardsProviderTools = toolApprovalsActive
    && (
      hasGuardedProviderTool(toolApprovalSend, parsedTools.tools)
      || usesOpenRouterWebPlugin
    )
  const guardedToolLoopOptions = guardsProviderTools
    ? {
      ...containerToolLoopOptions,
      prepareStep: withProviderToolEgressGuard({
        approval: toolApprovalSend,
        tools: parsedTools.tools,
        base: containerToolLoopOptions?.prepareStep,
        keepDeclarations: isAnthropicRoute,
        ...(usesOpenRouterWebPlugin
          ? { requestSearchOptions: { openrouter: { plugins: [] } } }
          : {}),
      }),
      stopWhen: [
        ...(containerToolLoopOptions?.stopWhen
          ? [containerToolLoopOptions.stopWhen].flat()
          : [stepCountIs(1)]),
        stopsOnWithheldProviderCall({
          approval: toolApprovalSend,
          tools: parsedTools.tools,
        }),
      ],
    }
    : containerToolLoopOptions
  const forcedSearchToolName = autoWebSearch.forceSearch && !isResume
    ? findForceableSearchToolName(parsedTools.tools)
    : undefined
  const searchToolLoopOptions = forcedSearchToolName && guardedToolLoopOptions
    ? {
      ...guardedToolLoopOptions,
      prepareStep: withForcedFirstSearchStep({
        base: guardedToolLoopOptions.prepareStep,
        toolName: forcedSearchToolName,
        thinking: reasoningLevel !== 'off'
          || model?.reasoningAlwaysOn === true,
      }),
    }
    : guardedToolLoopOptions

  if (autoWebSearch.forceSearch) {
    logger.set({
      attributes: {
        autoWebSearchForce: {
          tool: forcedSearchToolName ?? 'none',
        },
      },
    })
  }

  const resumeReplaysChangedTools = (toolIndex?.loadedNames().length ?? 0) > 0
    || (toolIndex?.openedConnectors().length ?? 0) > 0
  const bindThinkingFromStart = isResume
    && !!anthropicThinkingBinding
    && (!!reasoningEffort || resumeReplaysChangedTools)
  const toolLoopOptions = anthropicThinkingBinding && searchToolLoopOptions
    ? {
      ...searchToolLoopOptions,
      prepareStep: withAnthropicThinkingBinding({
        base: searchToolLoopOptions.prepareStep,
        thinking: anthropicThinkingBinding,
        toolNames: Object.keys(parsedTools.tools ?? {}),
        bindFromStart: bindThinkingFromStart,
        logger,
      }),
    }
    : searchToolLoopOptions

  if (
    bindThinkingFromStart
    && !toolLoopOptions
    && anthropicThinkingBinding
    && hasSignedAnthropicReasoning(resumeModelMessages)
  ) {
    Object.assign(providerOptions, {
      anthropic: {
        ...providerOptions.anthropic,
        thinking: anthropicThinkingBinding,
      },
    })
  }
  const followUpToolNames = new Set(
    Object.entries(parsedTools.tools ?? {})
      .filter(([, candidateTool]) => toolRequiresFollowUpTurn(candidateTool))
      .map(([toolName]) => toolName)
      .filter(toolName => !isArtifactToolName(toolName)),
  )
  const isApprovalGatedToolName = (toolName: string) => {
    return isConnectorToolName(toolName)
      || isBesidkaChatToolName(toolName)
      || isGoogleToolName(toolName)
      || toolName === SKILL_SCRIPTS_GATE_TOOL_NAME
  }
  const answerGuaranteeToolNames = new Set(
    [...followUpToolNames].filter((toolName) => {
      return !isSkillToolName(toolName)
        && !isToolIndexLoadToolName(toolName)
        && !isApprovalGatedToolName(toolName)
    }),
  )
  const persistenceFollowUpToolNames = new Set([
    ...answerGuaranteeToolNames,
    ...[...followUpToolNames].filter(isApprovalGatedToolName),
  ])

  let claimHeartbeats: ClaimHeartbeats | null = null
  const generationRunId = body.data.runId ?? createGenerationRunId()
  const generationAbort = new AbortController()
  const handover = areToolRoundsActive
    && (
      backgroundRound
      || (isBackgroundActive && !offOfferTools.has('background-tasks'))
    )
    ? createChatHandover({
      db,
      background: backgroundRound,
      start: {
        event,
        db,
        userId,
        chatId: chat.id,
        messageId: assistantMessagePublicId,
        sourceRunId: generationRunId,
        round: toolRound,
        costLimitUsd: backgroundRound?.costLimitUsd
          ?? (await readBackgroundTaskSettings(db, userId)).costLimitUsd,
        appOrigin: resolveRequestOrigin(event),
        timeZone: body.data.timeZone,
        logger,
      },
      abort: reason => generationAbort.abort(reason),
      logger,
    })
    : null

  const continuationClaimIds = !resume
    ? []
    : resume.round
      ? [toolRoundClaimId(resume.owner.messagePublicId, resume.round)]
      : resumeDecisions.map(decision => decision.approvalId)

  if (resume) {
    const isClaimed = await claimContinuation(
      db,
      continuationClaimIds,
      resume.owner,
    )

    if (!isClaimed) {
      await closeConnectorClients()
      await codeExecutionSession?.tracker.cleanup()
      logger.set({ attributes: { toolApproval: { claimLost: true } } })

      return createGenerationPendingResponse()
    }

    await putGenerationLease(
      useKV(),
      generationInProgressKvKey(chat.id, resume.owner.messagePublicId),
      generationRunId,
      logger,
    )

    claimHeartbeats = startClaimHeartbeats({
      db,
      owner: resume.owner,
      approvalIds: resumeDecisions
        .filter(decision => decision.approved)
        .map(decision => decision.approvalId),
      logger: aiLogger,
    })

    await settleClaimedContinuation({
      db,
      kv: useKV(),
      userId,
      decisions: resumeDecisions,
      logger: aiLogger,
    })
    await applyRememberGrants({
      db,
      userId,
      chatPublicId: chat.id,
      decisions: resumeDecisions,
      entries: toolApprovalSend.entries,
      logger: aiLogger,
    })

    const allowsLaterSearches = resumeDecisions.some((decision) => {
      return decision.approved
        && decision.remember === 'always'
        && isPrivateReadWebSearchDecision(
          decision,
          toolApprovalSend.entries.get(decision.toolName),
        )
    })

    if (allowsLaterSearches) {
      webSearchPrivateReadMode = 'allow'
    }

    for (const decision of resumeDecisions) {
      if (!decision.approved) {
        continue
      }

      toolApprovalSend.markApprovedByUser({
        toolCallId: decision.toolCallId,
        toolName: decision.toolName,
        input: decision.record.input,
      })

      if (decision.record.auditCallId !== null) {
        approvedAuditRows.set(decision.toolCallId, {
          auditCallId: decision.record.auditCallId,
          approval: connectorAuditApprovalOf(decision.remember),
        })
      }
    }

    parsedTools = {
      ...parsedTools,
      tools: wrapApprovedExecutions({
        tools: parsedTools.tools,
        decisions: resumeDecisions,
        db,
        owner: resume.owner,
        heartbeats: claimHeartbeats,
        onSettled: toolApprovalSend.consumeApprovedCall,
        onResult: (result) => {
          approvedToolResults.push(result)
        },
        logger: aiLogger,
      }),
    }
    aiLogger.set({
      attributes: {
        toolApproval: {
          continuation: true,
          approved: resumeDecisions.filter(decision => decision.approved)
            .length,
          denied: resumeDecisions.filter(decision => !decision.approved)
            .length,
          replayDenied: resumeDecisions.filter((decision) => {
            return decision.denialReason !== null
          }).length,
        },
      },
    })

    if (
      skillScriptsRun.gate.isActive
      && !skillScriptsRun.gate.isGrantMatched
      && resumeDecisions.some((decision) => {
        return decision.approved
          && decision.toolName === SKILL_SCRIPTS_GATE_TOOL_NAME
      })
    ) {
      skillScriptsAttachment = await skillScriptsRun.attach({
        isApproved: true,
      })
    }
  }

  if (skillScriptsAttachment?.container) {
    providerOptions.anthropic = {
      ...providerOptions.anthropic,
      container: skillScriptsAttachment.container,
    }
  }

  const generationLeaseKv = useKV()
  const generationLeaseKey = generationInProgressKvKey(
    chat.id,
    isResume ? assistantMessagePublicId : newMessage.id,
  )
  let activeGenerationRun: GenerationRun | null = null
  const stream = createUIMessageStream({
    onError(error) {
      return JSON.stringify(normalizeChatError({
        error,
        event,
        providerId: errorProviderId,
        keyOwner,
        usesGoogleSearch,
      }))
    },
    async execute({ writer }) {
      const messagePublicId = assistantMessagePublicId
      const kv = generationLeaseKv
      const generatingKey = generationLeaseKey

      // Mirrors the guard above: hold this flag for the lifetime of the
      // generation so a client retry of the same user message id (issue
      // #275 auto-recovery on visibilitychange) sees "still working" instead
      // of triggering a second concurrent streamText() call. It is a short
      // heartbeat-renewed lease, deleted in the finally block below.
      // Awaited: a client that disconnects and reconnects fast enough could
      // otherwise run the guard check above before this put() landed in KV,
      // see no flag, and start a second concurrent generation —
      // double-billing the provider for one user turn (caught by Codex's
      // automated review). Awaiting here guarantees the flag is visible
      // before any provider work begins.
      await putGenerationLease(kv, generatingKey, generationRunId, logger)

      const isLeaseHolder = supersededRunId === undefined
        || await confirmLeaseHolder({
          kv,
          key: generatingKey,
          runId: generationRunId,
          logger,
        })

      if (!isLeaseHolder) {
        logger.set({
          stage: 'generation-in-progress',
          attributes: { generationGuard: { takeoverLost: true } },
        })
        await closeConnectorClients()
        await codeExecutionSession?.tracker.cleanup()
        writeGenerationPending(writer)

        return
      }

      const generationGuardHeartbeat = startGenerationRun({
        kv,
        key: generatingKey,
        runId: generationRunId,
        logger,
        supersededRunIds: supersededRunId
          ? [supersededRunId, ...stoppedRunIds]
          : stoppedRunIds,
        onStopped: () => {
          if (isResume && handover?.isFollowed()) {
            handover.cut()

            return
          }

          generationAbort.abort(GENERATION_STOPPED_REASON)
        },
      })

      activeGenerationRun = generationGuardHeartbeat

      let backgroundSettlement: Parameters<ChatHandover['settle']>[0] = {
        continues: false,
        costUsd: null,
      }
      let settleRun: () => void = () => undefined
      const runSettled = new Promise<void>((resolve) => {
        settleRun = resolve
      })

      cfCtx?.waitUntil?.(runSettled)

      const streamHeartbeat = startStreamHeartbeat((chunk) => {
        writer.write(chunk)
      })

      try {
        const streamActivations = isResume ? [] : skillsSend.streamActivations

        for (const activationPart of streamActivations) {
          writer.write(activationPart)
        }

        let googleDataAnnounced = false
        const announceGoogleData = () => {
          if (googleDataAnnounced) {
            return
          }

          googleDataAnnounced = true
          writer.write({
            type: CHAT_GOOGLE_DATA_PART_TYPE,
            data: { holdsGoogleData: true },
            transient: true,
          })
        }

        if (holdsGoogleData) {
          announceGoogleData()
        }

        if (
          !isResume
          && (connectorNotices.length > 0 || consentConnectors.length > 0)
        ) {
          writer.write({
            type: CONNECTORS_NOTICE_PART_TYPE,
            data: { lines: connectorNotices, consentConnectors },
          })
        }

        const googleToolsWithheldPart = !isResume && googleToolsWithheldReason
          ? createGoogleToolsWithheldPart(googleToolsWithheldReason)
          : undefined

        if (googleToolsWithheldPart) {
          writer.write(googleToolsWithheldPart)
        }

        if (!isResume && missingFiles.length > 0) {
          writer.write({
            type: 'data-missing-files',
            data: {
              count: missingFiles.length,
              filenames: missingFiles
                .map(file => file.filename)
                .filter((name): name is string => Boolean(name)),
            },
          })
        }

        const hasOmittedContext = omittedHistoryMessages > 0
          || omittedContextFiles.length > 0
        const omittedContextFilesPart = !isResume && hasOmittedContext
          ? {
            type: OMITTED_CONTEXT_FILES_PART_TYPE,
            data: {
              modelName: model?.name,
              files: omittedContextFiles,
              ...(omittedHistoryMessages > 0
                ? { omittedMessages: omittedHistoryMessages }
                : {}),
            } satisfies OmittedContextFilesData,
          } as const
          : undefined

        if (omittedContextFilesPart) {
          writer.write(omittedContextFilesPart)
        }

        const knowledgeNoticePart = !isResume && knowledgeContext?.notice
          ? {
            type: KNOWLEDGE_NOTICE_PART_TYPE,
            data: {
              modelName: model?.name ?? modelId,
              notice: knowledgeContext.notice,
            } satisfies KnowledgeNoticeData,
          } as const
          : undefined

        if (knowledgeNoticePart) {
          writer.write(knowledgeNoticePart)
        }

        if (pastChatPreRetrieval) {
          const pastChatChipPart = buildPastChatChipPart(pastChatPreRetrieval)

          writer.write({
            type: 'tool-input-available',
            toolCallId: pastChatChipPart.toolCallId,
            toolName: 'search_chats',
            input: pastChatChipPart.input,
          })
          writer.write({
            type: 'tool-output-available',
            toolCallId: pastChatChipPart.toolCallId,
            output: pastChatChipPart.output,
          })
        }

        let result: MultiConsumerStreamTextResult
        let modelMessages: ModelMessage[] = []
        let mainLoopSteps: SearchAnswerContinuationStep[] = []
        const messagesForModel = isResume
          ? []
          : buildKnowledgeAwareMessagesForModel({
            messagesForAI: withSpokenReplyReminders(
              historyForModel,
              spokenQuestionIds,
            ),
            modelProviderId,
            mediaTurns: knowledge?.mediaTurns ?? [],
            excerpts: [
              knowledge?.excerpts,
              pastChatPreRetrieval?.block,
              artifactContextBlock,
            ]
              .filter((excerpts): excerpts is string => !!excerpts)
              .join('\n\n') || null,
            skillInvocationBlock: skillsSend.invocationBlock,
            userMessageId: newMessage.id,
          })

        function recordSdkWarnings(
          key: 'aiWarnings' | 'aiContinuationWarnings',
          steps: readonly SearchAnswerContinuationStep[],
        ) {
          const summary = summarizeSdkWarnings(steps)

          if (!summary) {
            return
          }

          aiLogger.set({ attributes: { [key]: summary } })
        }

        function recordToolLoopOutcome(outcome: SearchAnswerOutcome) {
          const { continuation } = outcome

          if (continuation) {
            const steps = [...mainLoopSteps, ...continuation.steps]

            recordSdkWarnings('aiContinuationWarnings', continuation.steps)

            recordAiStreamUsage({
              usage: sumLanguageModelUsages(steps.map(step => step.usage)),
              steps,
            })
          }

          aiLogger.set({
            attributes: {
              toolLoop: {
                steps: outcome.stepsCount,
                forcedStepToolCall: outcome.forcedStepToolCall,
                forcedStepRejectedToolCall:
                  outcome.forcedStepRejectedToolCall,
                continuationRan: outcome.continuationRan,
                continuationAttempts: outcome.continuationAttempts,
                continuationProducedText: outcome.continuationProducedText,
                continuationError: outcome.continuationError,
                continuationTruncated: outcome.continuationTruncated,
                continuationFinishReason: continuation?.finishReason,
                forcedStepError: outcome.forcedStepError,
                heldStepError: outcome.heldStepError,
                finishReason: outcome.finishReason,
              },
            },
          })
        }

        function recordAiStreamUsage(input: {
          usage: LanguageModelUsage
          steps: readonly SearchAnswerContinuationStep[]
          providerMetadata?: unknown
        }) {
          const textCost = gatewayId
            ? sumGatewayReportedStepCosts(input.steps)
            ?? readGatewayReportedCost(input.providerMetadata)
            : computeModelCost(
              modelId,
              telemetryProviderId,
              input.usage,
              input.steps,
            )
          const imageCost = generatedImage
            ? getImageGenerationCost(
              generatedImage.modelId,
              generatedImage.aspectRatio,
            )
            : undefined
          const search = resolveUnbundledSearchUsage({
            gatewayId,
            providerId: telemetryProviderId,
            modelId,
            steps: input.steps,
            approvedToolResults,
            rates: searchRates,
            externalSearchProvider,
            exaSearchLevel,
          })
          const searchCost = search?.cost
          const hasCost = textCost !== undefined
            || imageCost !== undefined
            || searchCost !== undefined
          const { usage } = input

          aiLogger.set({
            ai: {
              tokens: {
                input: usage.inputTokens ?? 0,
                output: usage.outputTokens ?? 0,
                reasoning: usage.outputTokenDetails?.reasoningTokens,
                total: usage.totalTokens
                  ?? ((usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)),
              },
              cost: hasCost
                ? (textCost ?? 0) + (imageCost ?? 0) + (searchCost ?? 0)
                : undefined,
            },
          })

          if (search) {
            aiLogger.set({
              attributes: {
                ai: {
                  webSearchUnits: search.units,
                  webSearchBillingUnit: search.billingUnit,
                  webSearchCost: search.cost,
                  webSearchProvider: search.provider,
                  googleSearchQueries: search.googleQueries,
                  googleSearchGroundedSteps: search.googleGroundedSteps,
                  googleSearchBillingUnit:
                    search.googleQueries === undefined
                      ? undefined
                      : search.billingUnit,
                  googleSearchCost: search.googleQueries === undefined
                    ? undefined
                    : search.cost,
                },
              },
            })
          }
        }

        try {
          if (isResume) {
            modelMessages = resumeModelMessages
          } else {
            assertOnlyDeliverableFileParts(messagesForModel, {
              inlineContainerFiles: isInlineContainerSend,
            })
            modelMessages = await convertToModelMessages(messagesForModel)
          }

          requestImages.setBaseline(countModelMessageImages(modelMessages))

          if (
            (!isResume || isRunCodeResume)
            && codeExecutionSession?.provider === 'anthropic'
          ) {
            modelMessages = appendAnthropicContainerUploads(
              modelMessages,
              codeExecutionSession.uploadedFileIds,
            )
          }

          const streamTimeout = resolveStreamTimeout({
            providerId: gatewayId ? undefined : telemetryProviderId,
            base: toolLoopOptions?.timeout,
            isRunCodeOn: codeExecutionSession !== undefined,
          })

          result = streamText({
            model: instance,
            instructions: buildChatInstructions({
              projectSystemPrompt,
              requestedTools,
              gatewayId,
              shouldNudgeNativeSearch: shouldNudgeNativeWebSearch(
                requestedTools,
                parsedTools,
              ),
              hasDeepSeekWebSearch,
              hasChatSearchTools: chatSearchToolsRegistered,
              memoryInstructions,
              knowledgeSystemBlock,
              hasKnowledgeTools: knowledgeToolsRegistered,
              artifactInstructions,
              documentsContextLine,
              canCreateDocuments,
              skillsInstructionBlock,
              connectorsInstructionBlock,
              googleToolsWithheldReason,
              expiredGoogleClients,
              toolIndexBlock: toolIndex?.instructions ?? null,
              autoWebSearchNeedsSearch: autoWebSearch.forceSearch
                && !isResume,
              codeExecutionInputNames:
                codeExecutionSession?.uploadedFileNames,
              canSaveRunCodeFiles: runCodeSaveBridge !== null,
              imageRequestInstruction,
              spokenReplyInstruction,
              currentDateInstruction,
            }),
            reasoning: reasoningEffort,
            messages: modelMessages,
            experimental_transform: guardsProviderTools
              ? [
                failWithheldProviderCalls({
                  approval: toolApprovalSend,
                  tools: parsedTools.tools,
                }),
                smoothStream(),
              ]
              : smoothStream(),
            // Only Vercel/Cloudflare populate gatewayMaxOutputTokens (from
            // the model's own catalog entry — see GatewayChatResult in
            // server/utils/gateways/index.ts). OpenRouter's builder leaves
            // this undefined on purpose: it already self-negotiates a safe
            // max_tokens per routed upstream, and OpenRouter's own
            // advertised max_completion_tokens can be LOWER than a model's
            // real capacity on some upstreams, so capping it here would risk
            // truncating outputs that work fine today. Direct-provider sends
            // never set this either, so they keep their existing uncapped
            // behavior unchanged.
            maxOutputTokens: gatewayMaxOutputTokens,
            async onEnd({ usage, providerMetadata, steps }) {
              mainLoopSteps = withoutOmittedStepCacheWrites(
                steps,
                toolLoop?.getCacheWritesOffStepIndex(),
                modelId,
              )
              recordAiStreamUsage({
                usage: resolveLoopUsage(usage, mainLoopSteps),
                steps: mainLoopSteps,
                providerMetadata,
              })
              recordSdkWarnings('aiWarnings', steps)
              await closeConnectorClients()
            },
            onError: closeConnectorClients,
            onAbort: closeConnectorClients,
            tools: parsedTools.tools,
            ...(toolApprovalSecret
              ? {
                toolApproval: toolApprovalSend.toolApproval,
                experimental_toolApprovalSecret: toolApprovalSecret,
              }
              : {}),
            ...(parsedTools.toolChoice && !isResume
              ? { toolChoice: parsedTools.toolChoice }
              : {}),
            ...withLoopStops(toolLoopOptions, [
              ...(isRunCodeRequestOffered
                ? [hasToolCall(RUN_CODE_REQUEST_TOOL_NAME)]
                : []),
              ...(handover ? [stopsForBackground] : []),
            ]),
            ...(streamTimeout ? { timeout: streamTimeout } : {}),
            abortSignal: generationAbort.signal,
            providerOptions,
          })
        } catch (exception) {
          const chatError = normalizeChatError({
            error: exception,
            event,
            providerId: errorProviderId,
            keyOwner,
            usesGoogleSearch,
          })

          logger.set({
            message: chatError.message,
            stage: 'start-stream',
            errorCode: chatError.code,
            providerStatus: chatError.status,
            providerRequestId: chatError.providerRequestId,
            errorMessage: chatError.why,
          })
          emitChatErrorLog({
            chatError,
            event,
            stage: 'start-stream',
            userId,
            chatId: chat.id,
            projectId: chat.projectId,
            modelId,
            reasoning: reasoningLevel,
            tools: requestedTools,
          })

          throw chatError
        }

        // `messageMetadata` runs for every stream part, and every
        // `finish-step` part (which carries the step's providerMetadata) is
        // emitted before the single `finish` part. Collecting them here and
        // reading them on `finish` is ordered by the stream itself — unlike
        // reading a value produced by streamText's `onEnd`, whose ordering
        // relative to this transform is not guaranteed. `tool-call`,
        // `tool-result`, and `tool-error` parts are buffered per step and
        // flushed into `finishedSteps` on that step's `finish-step` part, so
        // the Anthropic/OpenAI web_search structural fallback (which reads a
        // step's `content` array) sees the same shape it would from
        // `StepResult.content`.
        const finishedSteps: SearchAnswerContinuationStep[] = []
        const pendingStepContent: unknown[] = []
        let toolExecutionErrorCount = 0

        function buildRequestUsage(
          totalUsage: LanguageModelUsage,
          steps: readonly SearchAnswerContinuationStep[],
        ): MessageUsage | undefined {
          const gatewayCost = resolveLiveGatewayCost({
            gatewayId,
            steps,
            pricing: gatewayPricing,
            usage: totalUsage,
          })
          const baseUsage = buildMessageUsage(
            totalUsage,
            modelId,
            telemetryProviderId,
            gatewayCost?.totalCost,
            steps.map(step => step.usage),
          )
          const imageGenerationCost = generatedImage
            ? getImageGenerationCost(
              generatedImage.modelId,
              generatedImage.aspectRatio,
            )
            : undefined
          const search = resolveUnbundledSearchUsage({
            gatewayId,
            providerId: telemetryProviderId,
            modelId,
            steps,
            approvedToolResults,
            rates: searchRates,
            externalSearchProvider,
            exaSearchLevel,
          })
          const usageWithCosts = addSearchUsage(
            addImageGenerationCostToUsage(baseUsage, imageGenerationCost),
            search,
          )
          const usageWithEstimate = usageWithCosts && gatewayCost?.costEstimated
            ? { ...usageWithCosts, costEstimated: true }
            : usageWithCosts
          const usageWithKnowledge = knowledgeContext
            ? addKnowledgeContextUsage(usageWithEstimate, {
              steps,
              knowledgeTokens: knowledgeContext.knowledgeTokens,
              knowledgeMode: knowledgeContext.decision.mode,
            })
            : usageWithEstimate

          return addAutoWebSearchUsage(
            usageWithKnowledge,
            autoWebSearchOutcome,
            {
              score: autoWebSearch.score,
              searchProvider: autoWebSearchProvider,
            },
          )
        }

        function stopsForBackground(
          { steps }: { steps: readonly SearchAnswerContinuationStep[] },
        ): boolean {
          const isOverLimit = backgroundRound !== null
            && (backgroundRound.spentUsd ?? 0)
            + (getUsageCostUsd(buildRequestUsage(
              sumLanguageModelUsages(steps.map(step => step.usage)),
              steps,
            )) ?? 0) >= backgroundRound.costLimitUsd

          if (!handover || !(handover.shouldPause() || isOverLimit)) {
            return false
          }

          handover.markPaused()

          return true
        }

        function buildLiveMessageMetadata(
          totalUsage: LanguageModelUsage,
          steps: readonly SearchAnswerContinuationStep[],
        ) {
          const requestUsage = buildRequestUsage(totalUsage, steps)
          const usage = resume
            ? sumMessageUsages(resume.assistant.usage, requestUsage)
            : requestUsage

          return {
            createdAt: new Date().toISOString(),
            ...(usage ? { usage } : {}),
          }
        }
        const timeoutErrorText = (
          code: ChatErrorCode,
          reason: string | undefined,
        ): string => {
          const chatError = normalizeChatError({
            error: new Error(reason ?? 'stream timeout'),
            event,
            providerId: errorProviderId,
            keyOwner,
            code,
          })

          logger.set({
            message: chatError.message,
            stage: 'stream-timeout',
            errorCode: chatError.code,
            errorMessage: reason,
          })
          recordStreamError({
            chatError,
            error: undefined,
            stage: 'stream-timeout',
          }, aiLogger)
          emitChatErrorLog({
            chatError,
            event,
            stage: 'stream-timeout',
            userId,
            chatId: chat.id,
            projectId: chat.projectId,
            modelId,
            reasoning: reasoningLevel,
            tools: requestedTools,
          })

          return JSON.stringify(chatError)
        }
        const uiMessageStream = withVisibleTimeoutErrors(toUIMessageStream({
          stream: result.stream,
          originalMessages: resumedStoredMessage
            ? [...messagesForAI, resumedStoredMessage]
            : endOriginalMessagesOnUserTurn(messagesForAI, newMessage.id),
          generateMessageId: () => messagePublicId,
          sendSources: true,
          sendReasoning,
          messageMetadata({ part }) {
            if (
              part.type === 'tool-call'
              || part.type === 'tool-result'
              || part.type === 'tool-error'
            ) {
              if (
                part.type === 'tool-error'
                && isGoogleToolName(part.toolName)
                && isInvalidToolInputError(part.error)
              ) {
                googleSendPlan.callLog.recordInvalidInput(
                  part.toolCallId,
                  part.toolName,
                )
              }

              pendingStepContent.push(part)

              return undefined
            }

            if (part.type === 'finish-step') {
              if (pendingStepContent.some(isGoogleToolResultContent)) {
                announceGoogleData()
              }

              finishedSteps.push({
                usage: finishedSteps.length
                  === toolLoop?.getCacheWritesOffStepIndex()
                  ? withOmittedCacheWrites(part.usage, modelId)
                  : part.usage,
                providerMetadata: part.providerMetadata,
                content: [...pendingStepContent],
              })
              pendingStepContent.length = 0

              return undefined
            }

            if (part.type !== 'finish') {
              return undefined
            }

            return buildLiveMessageMetadata(part.totalUsage, finishedSteps)
          },
          onError(error) {
            const toolCallError = normalizeModelToolCallError({
              error,
              event,
              providerId: errorProviderId,
              keyOwner,
            })

            if (toolCallError) {
              logger.set({
                attributes: {
                  modelToolCallError: {
                    why: toolCallError.why,
                  },
                },
              })

              return JSON.stringify(toolCallError)
            }

            const toolExecutionError = normalizeToolExecutionError({
              error,
              event,
              isInOrganization: chat.organizationId !== null,
              modelKeyOwner: keyOwner,
            })

            if (toolExecutionError) {
              const isServerFailure = (toolExecutionError.status ?? 500) >= 500

              toolExecutionErrorCount += 1
              logger.set({
                attributes: {
                  toolExecutionError: {
                    count: toolExecutionErrorCount,
                    status: toolExecutionError.status,
                    code: toolExecutionError.code,
                    ...(isServerFailure
                      ? { why: toolExecutionError.why }
                      : {}),
                  },
                },
              })

              if (isServerFailure) {
                emitChatErrorLog({
                  chatError: toolExecutionError,
                  event,
                  stage: 'tool',
                  userId,
                  chatId: chat.id,
                  projectId: chat.projectId,
                  modelId,
                  reasoning: reasoningLevel,
                  tools: requestedTools,
                })
              }

              return JSON.stringify(toolExecutionError)
            }

            const chatError = normalizeChatError({
              error,
              event,
              providerId: errorProviderId,
              keyOwner,
              usesGoogleSearch,
              ...googleSafeguardGatewayErrorOverride({
                gatewayId,
                safeguardsSent: gatewayGoogleSafeguards,
                error,
              }),
            })

            logger.set({
              message: chatError.message,
              stage: 'stream',
              errorCode: chatError.code,
              providerStatus: chatError.status,
              providerRequestId: chatError.providerRequestId,
              errorMessage: chatError.why,
            })
            recordStreamError({
              chatError,
              error,
              stage: 'stream',
              providerId: errorProviderId,
            }, aiLogger)
            emitChatErrorLog({
              chatError,
              event,
              stage: 'stream',
              userId,
              chatId: chat.id,
              projectId: chat.projectId,
              modelId,
              reasoning: reasoningLevel,
              tools: requestedTools,
            })

            return JSON.stringify(chatError)
          },
        }), timeoutErrorText)
        const toolApprovalCollector = createToolApprovalStreamCollector(
          toolApprovalSend,
        )
        const approvalUiMessageStream = toolApprovalsActive
          ? toolApprovalCollector.apply(uiMessageStream)
          : uiMessageStream
        const correctedUiMessageStream = emitSourcesForExternalSearchResults(
          insertParagraphBreakAfterNonTextGap(
            connectorImageSaver
              ? withConnectorImageParts(
                approvalUiMessageStream,
                connectorImageSaver,
              ) as typeof approvalUiMessageStream
              : approvalUiMessageStream,
          ),
        )

        function startSearchAnswerContinuation(
          searchResults: CollectedSearchResult[],
        ): SearchAnswerContinuationRun {
          const continuationResult = streamText({
            model: instance,
            instructions: buildChatInstructions({
              projectSystemPrompt,
              requestedTools: [],
              gatewayId,
              shouldNudgeNativeSearch: false,
              hasDeepSeekWebSearch: false,
              hasChatSearchTools: false,
              memoryInstructions,
              knowledgeSystemBlock,
              hasKnowledgeTools: false,
              skillsInstructionBlock: skillsSend.activeSkillsBlock,
              connectorsInstructionBlock,
              googleToolsWithheldReason,
              expiredGoogleClients,
              spokenReplyInstruction,
              currentDateInstruction,
            }),
            reasoning: capContinuationReasoningEffort(reasoningEffort),
            messages: buildSearchAnswerContinuationMessages(
              modelMessages,
              searchResults,
            ),
            experimental_transform: smoothStream(),
            maxOutputTokens: gatewayMaxOutputTokens,
            timeout: resolveStreamTimeout({
              providerId: gatewayId ? undefined : telemetryProviderId,
              base: { totalMs: TOOL_LOOP_CONTINUATION_TIMEOUT_MS },
            }),
            abortSignal: generationAbort.signal,
            providerOptions: omitPromptCacheControl(providerOptions, modelId),
          })

          return {
            stream: toUIMessageStream({
              stream: continuationResult.stream,
              sendStart: false,
              sendFinish: false,
              sendSources: true,
              sendReasoning,
              onError: error => exceptionMessage(error),
            }),
            settleUsage: async () => {
              return withOmittedCacheWrites(
                await continuationResult.totalUsage,
                modelId,
              )
            },
            settle: async () => {
              const steps = withoutStepCacheWrites(
                await continuationResult.steps,
                modelId,
              )

              return {
                usage: sumLanguageModelUsages(steps.map((step) => {
                  return step.usage
                })),
                steps,
                finishReason: await continuationResult.finishReason,
              }
            },
          }
        }

        function startSkippedFilesSummary(
          summaryMessages: ModelMessage[],
        ): SearchAnswerContinuationRun {
          const summaryResult = streamText({
            model: instance,
            instructions: SKIPPED_FILES_SUMMARY_INSTRUCTIONS,
            reasoning: capContinuationReasoningEffort(reasoningEffort),
            messages: summaryMessages,
            experimental_transform: smoothStream(),
            maxOutputTokens: gatewayMaxOutputTokens,
            timeout: resolveStreamTimeout({
              providerId: gatewayId ? undefined : telemetryProviderId,
              base: { totalMs: TOOL_LOOP_CONTINUATION_TIMEOUT_MS },
            }),
            abortSignal: generationAbort.signal,
            providerOptions: omitPromptCacheControl(providerOptions, modelId),
          })

          return {
            stream: toUIMessageStream({
              stream: summaryResult.stream,
              sendStart: false,
              sendFinish: false,
              sendReasoning: false,
              onError: error => exceptionMessage(error),
            }),
            settleUsage: async () => {
              return withOmittedCacheWrites(
                await summaryResult.totalUsage,
                modelId,
              )
            },
            settle: async () => {
              const steps = withoutStepCacheWrites(
                await summaryResult.steps,
                modelId,
              )

              return {
                usage: sumLanguageModelUsages(steps.map((step) => {
                  return step.usage
                })),
                steps,
                finishReason: await summaryResult.finishReason,
              }
            },
          }
        }

        const searchAnswerGuarantee = toolLoop
          ? withSearchAnswerGuarantee({
            stream: correctedUiMessageStream,
            followUpToolNames: answerGuaranteeToolNames,
            deliverableToolNames: artifactToolsRegistered
              || documentToolsRegistered
              ? new Set([
                ...(artifactToolsRegistered ? ARTIFACT_TOOL_NAMES : []),
                ...(documentToolsRegistered ? [DOCUMENT_TOOL_NAME] : []),
              ])
              : undefined,
            forcedStepIndex: toolLoop.maxSteps - 1,
            isRunStopped: async () => {
              return generationAbort.signal.aborted
                || await generationGuardHeartbeat.confirmState() !== 'current'
            },
            isContinuedInNextRound: () => {
              return areToolRoundsActive
                && (didRequestRunCode || handover?.isPaused() === true)
            },
            startContinuation: startSearchAnswerContinuation,
            buildFinishMessageMetadata: (continuation) => {
              const steps = [...finishedSteps, ...continuation.steps]

              return buildLiveMessageMetadata(
                sumLanguageModelUsages(steps.map(step => step.usage)),
                steps,
              )
            },
          })
          : undefined
        const guaranteedUiMessageStream = searchAnswerGuarantee?.stream
          ?? correctedUiMessageStream
        const codeExecutionStream = codeExecutionSession
          ? createCodeExecutionStream({
            provider: codeExecutionSession.provider,
            modelId,
            userId,
            keyScope,
            organizationId: chat.organizationId,
            apiKey: codeExecutionSession.apiKey,
            filesEnabled: codeExecutionSession.outputFilesActive,
            skillsAttached: skillScriptsAttachment?.attachedCount ?? 0,
            tracker: codeExecutionSession.tracker,
            rates: resolveCodeExecutionRatesFromConfig(),
            isGoogleDerived: isGoogleDerivedSend,
            ...(runCodeSaveBridge ? { saveBridge: runCodeSaveBridge } : {}),
            userImageNames: codeExecutionSession.userImageNames,
            logger: aiLogger,
          })
          : undefined
        const codeExecutedUiMessageStream = codeExecutionStream
          ? codeExecutionStream.apply(
            guaranteedUiMessageStream as ReadableStream<UIMessageChunk>,
          ) as typeof guaranteedUiMessageStream
          : guaranteedUiMessageStream
        const skippedFilesSummary = codeExecutionStream
          && codeExecutionSession?.outputFilesActive
          ? withSkippedFilesSummary({
            stream: codeExecutedUiMessageStream as ReadableStream<
              UIMessageChunk
            >,
            getFiles: codeExecutionStream.getEndOfStepFiles,
            isPaused: () => {
              return toolApprovalCollector.isPaused()
            },
            userText: readLastUserText(modelMessages, [
              TOOL_ROUND_CONTINUE_PROMPT,
            ]),
            startSummary: startSkippedFilesSummary,
            buildFinishMessageMetadata: (continuation) => {
              const steps = [
                ...finishedSteps,
                ...(searchAnswerGuarantee?.getOutcome().continuation?.steps
                  ?? []),
                ...continuation.steps,
              ]

              return buildLiveMessageMetadata(
                sumLanguageModelUsages(steps.map(step => step.usage)),
                steps,
              )
            },
          })
          : undefined
        const summarizedUiMessageStream = skippedFilesSummary
          ? skippedFilesSummary.stream as typeof codeExecutedUiMessageStream
          : codeExecutedUiMessageStream
        const toolBudgetSnapshot = {
          model: modelId,
          gateway: gatewayId ?? null,
          reasoning: reasoningLevel,
          connectorIds: connectorsRun?.connectorIds ?? [],
          exaSearchLevel,
        }
        const answeredUiMessageStream = areToolRoundsActive
          ? withToolBudgetPart(
            summarizedUiMessageStream as ReadableStream<UIMessageChunk>,
            (hadError) => {
              return decideToolBudgetPart({
                hadError,
                round: toolRound,
                toolLoopMaxSteps: toolLoop?.maxSteps,
                outcome: searchAnswerGuarantee?.getOutcome(),
                approval: toolApprovalSend,
                isPaused: toolApprovalCollector.isPaused(),
                didRequestRunCode,
                isHandedOver: handover?.isPaused() === true,
                snapshot: toolBudgetSnapshot,
                logger: aiLogger,
              })
            },
          ) as typeof summarizedUiMessageStream
          : summarizedUiMessageStream
        const [clientStream, persistenceStream] = answeredUiMessageStream.tee()

        writer.merge(filterRecoverableUIMessageStreamErrors(clientStream))

        const persistResult = await persistAssistantMessageFromStream({
          stream: persistenceStream,
          result,
          db,
          event,
          providerId: telemetryProviderId,
          supportedProviderId: errorProviderId,
          keyOwner,
          userId,
          organizationId: chat.organizationId,
          chatId: chat.id,
          projectId: chat.projectId,
          modelId,
          reasoning: reasoningLevel,
          tools: requestedTools,
          publicId: messagePublicId,
          searchRates,
          externalSearchProvider,
          exaSearchLevel,
          logger,
          gatewayId,
          gatewayPricing,
          vercelGatewayClient,
          scheduleBackgroundWork: cfCtx?.waitUntil?.bind(cfCtx),
          followUpToolNames: persistenceFollowUpToolNames,
          knowledgeTokens: knowledgeContext?.knowledgeTokens,
          knowledgeMode: knowledgeContext?.decision.mode,
          autoWebSearch: autoWebSearchOutcome,
          autoWebSearchScore: autoWebSearch.score,
          autoWebSearchProvider,
          pastChatChipPart: pastChatPreRetrieval
            ? buildPastChatChipPart(
              pastChatPreRetrieval,
            ) as UIMessage['parts'][number]
            : undefined,
          skillActivationParts: isResume
            ? []
            : skillsSend.streamActivations as unknown as UIMessage['parts'],
          googleToolsWithheldPart: googleToolsWithheldPart
            ? googleToolsWithheldPart as unknown as UIMessage['parts'][number]
            : undefined,
          omittedContextFilesPart: omittedContextFilesPart
            ? omittedContextFilesPart as unknown as UIMessage['parts'][number]
            : undefined,
          knowledgeNoticePart: knowledgeNoticePart
            ? knowledgeNoticePart as unknown as UIMessage['parts'][number]
            : undefined,
          googleToolOutcomeOf: googleSendPlan.callLog.outcomeOf,
          resume: resume && resumedStoredMessage
            ? {
              storedMessage: resumedStoredMessage,
              storedPartCount: resume.assistant.parts.length,
              previousUsage: resume.assistant.usage,
            }
            : undefined,
          getConnectorSecrets: connectorsRun?.secrets,
          isGoogleDerived: isGoogleDerivedSend,
          ensureGoogleDataFlag,
          approvedToolResults,
          getCacheWritesOffStepIndex: toolLoop?.getCacheWritesOffStepIndex,
          getSearchAnswerContinuation: () => {
            return mergeContinuationResults(
              searchAnswerGuarantee?.getOutcome().continuation,
              skippedFilesSummary?.getOutcome().continuation,
            )
          },
          getCodeExecutionFileIds: codeExecutionStream?.getSavedFileIds,
          getRunState: async () => {
            if (await handover?.isStopped()) {
              generationGuardHeartbeat.markStopped()
            }

            return await generationGuardHeartbeat.confirmState()
          },
          cutReply: handover
            ? {
              isCut: handover.isCut,
              storesAfterStop: () => isResume && handover.isFollowed(),
              budgetPart: createToolBudgetPart({
                ...toolBudgetSnapshot,
                round: toolRound,
                maxRounds: TOOL_ROUNDS_PER_MESSAGE,
                reason: 'paused',
              }),
              getUsage: () => {
                return finishedSteps.length > 0
                  ? buildRequestUsage(
                    sumLanguageModelUsages(finishedSteps.map((step) => {
                      return step.usage
                    })),
                    finishedSteps,
                  )
                  : undefined
              },
            }
            : undefined,
          userMessagePublicId: isResume ? undefined : newMessage.id,
        })
        const wasPersisted = persistResult.persisted

        backgroundSettlement = {
          continues: persistResult.continuesInRound === true,
          costUsd: persistResult.costUsd ?? null,
        }

        if (backgroundRound) {
          backgroundRound.outcome = {
            isFailed: !wasPersisted || !(
              persistResult.answered
              || persistResult.continuesInRound
              || toolApprovalCollector.isPaused()
            ),
          }
        }

        if (persistResult.stopped) {
          aiLogger.set({
            stage: 'stopped',
            attributes: { assistantPersist: { stopped: true } },
          })
        }

        if (
          resume
          && wasPersisted
          && !toolApprovalCollector.isPaused()
        ) {
          await deleteResumedTurn(
            messagePublicId,
            resume.assistant.parts,
            !persistResult.continuesInRound,
            aiLogger,
          )
        }

        if (persistResult.continuesInRound) {
          await keepResultsForNextRound({
            kv,
            userId,
            chatPublicId: chat.id,
            messagePublicId,
            parts: persistResult.pausedParts ?? [],
            logger: aiLogger,
          })
        }

        if (
          toolApprovalsActive
          && wasPersisted
          && toolApprovalCollector.isPaused()
        ) {
          await recordPendingToolApprovals({
            kv,
            userId,
            chatPublicId: chat.id,
            messagePublicId,
            approval: toolApprovalSend,
            collector: toolApprovalCollector,
            snapshot: {
              model: modelId,
              gateway: gatewayId ?? null,
              reasoning: reasoningLevel,
              connectorIds: connectorsRun?.connectorIds ?? [],
              exaSearchLevel,
            },
            hashArgs: hashConnectorArgs,
            db,
            pausedParts: persistResult.pausedParts ?? [],
            logger: aiLogger,
          })
        }

        if (searchAnswerGuarantee) {
          recordToolLoopOutcome(searchAnswerGuarantee.getOutcome())
        }

        if (skippedFilesSummary?.getOutcome().ran) {
          const summaryOutcome = skippedFilesSummary.getOutcome()

          aiLogger.set({
            attributes: {
              skippedFilesSummary: {
                skipped: summaryOutcome.skipped,
                producedText: summaryOutcome.producedText,
                ...(summaryOutcome.error
                  ? { error: summaryOutcome.error }
                  : {}),
              },
            },
          })
        }

        if (persistResult.emptyAnswerFailure) {
          const emptyAnswerError = normalizeChatError({
            error: new Error('assistant-empty-answer'),
            event,
            providerId: errorProviderId,
            keyOwner,
            code: 'assistant-empty-answer',
          })

          logger.set({
            message: emptyAnswerError.message,
            stage: 'assistant-empty-answer',
            errorCode: emptyAnswerError.code,
          })
          recordStreamError({
            chatError: emptyAnswerError,
            error: undefined,
            stage: 'assistant-empty-answer',
          }, aiLogger)
          emitChatErrorLog({
            chatError: emptyAnswerError,
            event,
            stage: 'assistant-empty-answer',
            userId,
            chatId: chat.id,
            projectId: chat.projectId,
            modelId,
            reasoning: reasoningLevel,
            tools: requestedTools,
          })
          writer.write({
            type: 'error',
            errorText: JSON.stringify(emptyAnswerError),
          })
        }

        // The service worker has to show every push it receives, even over a
        // visible window (WebKit revokes the subscription otherwise), so a
        // device in use is left out here, before the send, and its open page
        // shows an in-app message instead. The connection of this request says
        // nothing about it: iOS suspends a page without closing it.
        // `skipActiveDevices` therefore waits, at most 20s, for the next
        // presence report of a device that was just in use, which stays inside
        // the 30s waitUntil budget. See docs/push-notifications.md, "Devices
        // in use".
        if (
          wasPersisted
          && !persistResult.emptyAnswerFailure
          && !generationAbort.signal.aborted
          && !handover?.isFollowed()
          && !(handover && persistResult.continuesInRound)
          && cfCtx?.waitUntil
        ) {
          const runtimeConfig = useRuntimeConfig()

          let targetOrigin: string | undefined

          try {
            targetOrigin = resolveRequestOrigin(event)
          } catch (exception) {
            void exception
            targetOrigin = undefined
          }

          cfCtx.waitUntil(sendPushNotificationToUser(
            db,
            userId,
            {
              title: 'Your response is ready',
              body: 'Open the chat to see what Besidka generated for you.',
              url: `/chats/${params.data.slug}`,
            },
            {
              subject: buildVapidSubject(runtimeConfig.vapidSubject),
              publicKey: runtimeConfig.public.vapidPublicKey || undefined,
              privateKey: runtimeConfig.vapidPrivateKey || undefined,
            },
            cfCtx.waitUntil.bind(cfCtx),
            targetOrigin,
            { skipActiveDevices: true },
          ))
        }

        // Emit the dedicated AI wide event AFTER the persistence stream is
        // fully consumed. By this point streamText's `onEnd` has fired and
        // written the `ai.{tokens, cost}` block to `aiLogger`. Emitting
        // earlier races with that write and triggers evlog's "set called
        // after emit" warning.
        //
        // Standalone `createRequestLogger().emit()` does NOT dispatch
        // through the Nitro hook system that our `evlog-drain.ts` plugin
        // registers — it goes through evlog's `globalDrain` /
        // `globalPluginRunner`, which the Nitro adapter doesn't populate.
        // So `emit()` builds the event + console.log's it (visible in CF
        // Observability) but never ships it to Axiom on its own. We manually
        // push the built wide event to the same Axiom drains used by the
        // Nitro hook, registered via waitUntil so the Worker stays alive
        // until the fetch resolves.
        aiLogger.set({
          attributes: {
            generationGuard: {
              heartbeats: generationGuardHeartbeat.getRenewalCount(),
            },
          },
        })

        const sendDenials = toolApprovalSend.getDenials()

        if (Object.keys(sendDenials).length > 0) {
          aiLogger.set({
            attributes: { toolApproval: { sendDenied: sendDenials } },
          })
        }

        if (chatSearchBudget && chatSearchToolsRegistered) {
          aiLogger.set({
            attributes: {
              chatSearch: {
                registered: true,
                usedCalls: chatSearchBudget.usedCalls,
              },
            },
          })
        }

        if (chatSearchBudget && memoryToolsRegistered) {
          aiLogger.set({
            attributes: {
              memoryTools: {
                registered: true,
                writesEnabled: userMessageText !== null
                  && !isGoogleDerivedSend()
                  && !(
                    memoryPermissionModes?.memory_write === 'blocked'
                    && memoryPermissionModes.memory_forget === 'blocked'
                  ),
                writesLocked: chatSearchBudget.untrustedResultSeen,
                usedCalls: chatSearchBudget.usedCalls,
              },
            },
          })
        }

        const aiWideEvent = aiLogger.emit({
          message: 'AI stream completed',
          status: 200,
        })

        if (aiWideEvent && cfCtx?.waitUntil) {
          cfCtx.waitUntil(shipWideEventToAxiom(aiWideEvent))
        }

        if (
          wasPersisted
          && !persistResult.emptyAnswerFailure
          && persistResult.answered
        ) {
          const firstChatMessageTracking = trackFirstChatMessage({
            userId,
            providerId: telemetryProviderId,
            path: aiStreamPath,
            parentRequestId,
            waitUntil: cfCtx?.waitUntil?.bind(cfCtx),
          })

          if (cfCtx?.waitUntil) {
            cfCtx.waitUntil(firstChatMessageTracking)
          } else {
            await firstChatMessageTracking
          }
        }
      } finally {
        try {
          streamHeartbeat.stop()
          await closeConnectorClients()
          await codeExecutionSession?.tracker.cleanup()
          claimHeartbeats?.stopAll()

          if (resume && generationGuardHeartbeat.isStopped()) {
            await expireStoppedContinuationClaims({
              db,
              claimIds: continuationClaimIds,
              userId,
              logger: aiLogger,
            })
          }

          await generationGuardHeartbeat.release()
          await handover?.settle(backgroundSettlement)
        } finally {
          settleRun()
        }
      }
    },
  })

  return withClientDisconnectResponse(
    createUIMessageStreamResponse({ stream }),
    () => {
      logClientDisconnect({
        aiStreamPath,
        parentRequestId,
        chatId: chat.id,
        userId,
        modelId,
        runId: generationRunId,
        isStoppedRun: generationAbort.signal.aborted,
        waitUntil: cfCtx?.waitUntil?.bind(cfCtx),
        endRun: isResume && !handover
          ? undefined
          : async () => {
            if (
              !generationAbort.signal.aborted
              && await handover?.request()
            ) {
              return { leaseReleased: false, handedOver: true }
            }

            if (isResume) {
              return { leaseReleased: false }
            }

            if (activeGenerationRun) {
              activeGenerationRun.markStopped()
            } else {
              generationAbort.abort(GENERATION_STOPPED_REASON)
            }

            return await endDisconnectedRun({
              kv: generationLeaseKv,
              key: generationLeaseKey,
              runId: generationRunId,
            })
          },
      })
    },
  )
})

interface ContinuationChatRow {
  id: string
  publicId: string | null
  role: string
  parts: unknown
  tools: string[] | null
  reasoning: string
  usage: unknown
  createdAt: Date
}

interface PreparedBesidkaChatTools extends BesidkaChatToolsRun {
  instructions: string
}

/**
 * How many more tools and definition bytes a step may carry once the native
 * tools, every tool offered up front and the index's own tools
 * (`loaderToolCount`) are counted.
 */
function toolIndexRoom(input: {
  besidka: PreparedBesidkaChatTools | null
  connectors: ConnectorToolsRun | null
  nativeToolCount: number
  loaderToolCount: number
}): { tools: number, bytes: number } {
  const upFrontCount = (input.besidka?.upFrontNames.length ?? 0)
    + (input.connectors?.upFrontNames.length ?? 0)

  return {
    tools: CONNECTOR_TOOLS_PER_REQUEST - input.nativeToolCount
      - upFrontCount - input.loaderToolCount,
    bytes: CONNECTOR_TOOL_DEFINITIONS_MAX_BYTES
      - (input.besidka?.definitionBytes ?? 0)
      - (input.connectors?.definitionBytes ?? 0),
  }
}

/**
 * The tool index of a send (`server/utils/ai/tool-index.ts`): the Besidka
 * and connector tools that were not offered up front, with the room a step
 * has left for loading them once every up-front tool and the load tool are
 * counted (40 tools, 32 KiB of Besidka and connector definitions). Null when
 * nothing is deferred or no room is left.
 */
function attachToolIndex(input: {
  besidka: PreparedBesidkaChatTools | null
  connectors: ConnectorToolsRun | null
  nativeToolCount: number
  onConnectorOpened?: (connectorId: string) => void
  logger: { set: (data: Record<string, unknown>) => void }
}): ToolIndex | null {
  const entries = [
    ...input.besidka?.indexEntries ?? [],
    ...input.connectors?.indexEntries ?? [],
  ]
  const upFrontNames = [
    ...input.besidka?.upFrontNames ?? [],
    ...input.connectors?.upFrontNames ?? [],
  ]
  const catalogConnectors = input.connectors?.catalog ?? []
  const room = toolIndexRoom({
    besidka: input.besidka,
    connectors: input.connectors,
    nativeToolCount: input.nativeToolCount,
    loaderToolCount: catalogConnectors.length > 0 ? 2 : 1,
  })
  const liveConnectorCount = input.connectors?.connectorIds.length ?? 0
  const toolIndex = createToolIndex({
    entries,
    room,
    upFrontNames: new Set(upFrontNames),
    ...(catalogConnectors.length > 0
      ? {
        catalog: {
          connectors: catalogConnectors,
          maxOpen: Math.max(0, CONNECTORS_PER_SEND - liveConnectorCount),
          maxOpenLegacySse: Math.max(
            0,
            CONNECTOR_SSE_PER_SEND
            - (input.connectors?.liveLegacySseCount ?? 0),
          ),
          onOpen: (connector) => {
            input.onConnectorOpened?.(connector.connectorId)
          },
        },
      }
      : {}),
    logger: input.logger,
  })

  if (entries.length > 0 || catalogConnectors.length > 0) {
    input.logger.set({
      attributes: {
        toolIndex: {
          entries: entries.length,
          catalogConnectors: catalogConnectors.length,
          roomTools: room.tools,
          roomBytes: room.bytes,
          ...(toolIndex ? {} : { noRoom: true }),
        },
      },
    })
  }

  return toolIndex
}

/**
 * Loads the index entries the user's own latest message most likely needs
 * (`matchToolIndexEntries`: an action verb and a thing, in several
 * languages) before the first step, so a model that never calls
 * `tool_index__load` still has them. They go through the same load, caps and
 * approval path as a load the model makes.
 */
function prefetchToolIndexEntries(
  toolIndex: ToolIndex,
  userText: string,
  logger: { set: (data: Record<string, unknown>) => void },
): void {
  const names = matchToolIndexEntries(userText, toolIndex.entries)

  if (names.length === 0) {
    return
  }

  const result = toolIndex.load(names)

  logger.set({
    attributes: {
      toolIndex: {
        prefetched: result.loaded.length,
        prefetchRefused: result.tooLarge.length,
      },
    },
  })
}

/**
 * Gives an Always on connector's up-front tools priority over Besidka's:
 * both were sized against the same room (40 tools and 32 KiB minus the
 * native tools and the index reserve), so when together they do not fit,
 * Besidka's last up-front tools move to the tool index, where they stay
 * reachable.
 */
function fitBesidkaUpFrontTools(input: {
  besidka: PreparedBesidkaChatTools | null
  connectors: ConnectorToolsRun | null
  nativeToolCount: number
  reserve: { tools: number, bytes: number }
}): PreparedBesidkaChatTools | null {
  const { besidka, connectors } = input

  if (!besidka || !connectors || connectors.upFrontNames.length === 0) {
    return besidka
  }

  const { upFront, demoted } = fitUpFrontTools({
    keptTools: connectors.upFrontNames.length,
    keptBytes: connectors.definitionBytes,
    demotable: besidka.upFrontEntries,
    maxTools: CONNECTOR_TOOLS_PER_REQUEST - input.nativeToolCount
      - input.reserve.tools,
    maxBytes: CONNECTOR_TOOL_DEFINITIONS_MAX_BYTES - input.reserve.bytes,
  })

  if (demoted.length === 0) {
    return besidka
  }

  return {
    ...besidka,
    upFrontNames: upFront.map(entry => entry.name),
    upFrontEntries: upFront,
    indexEntries: [...demoted, ...besidka.indexEntries],
    definitionBytes: upFront.reduce((total, entry) => {
      return total + entry.bytes
    }, 0),
  }
}

/**
 * Removes the deferred tools from a send that has no room for the tool
 * index, so a tool meant to wait for a load is never offered up front.
 */
function withoutDeferredTools(
  tools: ToolSet | undefined,
  entries: ReadonlyArray<{ name: string }>,
): ToolSet | undefined {
  if (!tools || entries.length === 0) {
    return tools
  }

  const deferredNames = new Set(entries.map(entry => entry.name))

  return Object.fromEntries(Object.entries(tools).filter(([toolName]) => {
    return !deferredNames.has(toolName)
  }))
}

/**
 * The Besidka tools of a send, loaded only once the gate passed (the
 * `besidka-tools` opt-in flag, `tool-approvals` and a tool-capable model):
 * the chat's Besidka row decides whether there are any (on by default; a
 * new chat's first send may carry the choice made before it had a slug,
 * which is stored here), then the user's mode for every tool is resolved in
 * one read before a tool is offered. The tools offered up front fit in the
 * room the native tools and `reserve` (the room kept for the tool index)
 * left: at most 24, 40 tools and 32 KiB in all. Every other tool that is
 * not Blocked goes to the tool index, so none is out of reach.
 */
async function prepareBesidkaChatTools(input: {
  db: ReturnType<typeof useDb>
  userId: number
  spaceId: SpaceId
  organizationPolicy: OrganizationPolicy | null
  offOfferTools: OffOfferTools
  chatPublicId: string
  chatSlug: string
  siteUrl: string
  requestedEnabled: boolean | undefined
  existingToolCount: number
  reserve: { tools: number, bytes: number }
  consumeClearedCall: (call: ClearedCallCheck) => boolean
  isApprovedByUser: (call: ClearedCallCheck) => boolean
  guard: UntrustedContentGuard | undefined
  holdsGoogleData: () => boolean
  onGoogleDerivedRead: () => void
  logger: { set: (data: Record<string, unknown>) => void }
}): Promise<PreparedBesidkaChatTools> {
  const { db, userId, logger } = input
  const { readBesidkaChatSettings, setBesidkaChatEnabled } = await import(
    '~~/server/utils/besidka-tools/chat-settings'
  )
  const { listChatExposedBesidkaTools } = await import(
    '~~/server/utils/besidka-tools/registry'
  )
  const { resolveBesidkaPermissionModes } = await import(
    '~~/server/utils/besidka-tools/permissions'
  )
  const [settings, modes] = await Promise.all([
    readBesidkaChatSettings(db, userId, input.chatPublicId),
    resolveBesidkaPermissionModes(
      userId,
      listChatExposedBesidkaTools().map(besidkaTool => besidkaTool.name),
      db,
      input.organizationPolicy,
      input.offOfferTools,
    ),
  ])
  let isEnabled = settings.enabled

  if (
    input.requestedEnabled !== undefined
    && input.requestedEnabled !== settings.enabled
  ) {
    isEnabled = input.requestedEnabled

    try {
      await setBesidkaChatEnabled(db, userId, input.chatPublicId, isEnabled)
    } catch (exception) {
      logger.set({
        attributes: {
          besidkaTools: {
            selectionPersist: 'failed',
            error: exceptionMessage(exception),
          },
        },
      })
    }
  }

  const adapter = await import('~~/server/utils/besidka-tools/chat-adapter')

  if (!isEnabled) {
    logger.set({ attributes: { besidkaTools: { enabled: false } } })

    return {
      tools: {},
      approvalEntries: new Map(),
      definitionBytes: 0,
      upFrontNames: [],
      upFrontEntries: [],
      indexEntries: [],
      instructions: adapter.BESIDKA_TOOLS_INSTRUCTIONS,
    }
  }

  const run = await adapter.buildBesidkaChatTools({
    db,
    userId,
    spaceId: input.spaceId,
    currentChatSlug: input.chatSlug,
    siteUrl: input.siteUrl,
    modes,
    chatGrants: settings.alwaysAllowTools,
    maxTools: CONNECTOR_TOOLS_PER_REQUEST - input.existingToolCount
      - input.reserve.tools,
    maxBytes: CONNECTOR_TOOL_DEFINITIONS_MAX_BYTES - input.reserve.bytes,
    consumeClearedCall: input.consumeClearedCall,
    isApprovedByUser: input.isApprovedByUser,
    limitCalls: adapter.createBesidkaCallLimiter(useKV()),
    ...(input.guard ? { guard: input.guard } : {}),
    holdsGoogleData: input.holdsGoogleData,
    onGoogleDerivedRead: input.onGoogleDerivedRead,
    logger,
  })

  return {
    ...run,
    instructions: adapter.buildBesidkaToolsInstructions({
      modes,
      holdsGoogleData: input.holdsGoogleData(),
    }),
  }
}

type PreparedToolApprovalContinuation
  = | { response: Response }
    | { resume: ToolApprovalResume, sendBody: ChatSendBody }

function createGenerationPendingResponse(): Response {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute({ writer }) {
        writeGenerationPending(writer)
      },
    }),
  })
}

/**
 * The "another run is generating this message" answer the client turns
 * into its waiting state and resends a few seconds later.
 */
function writeGenerationPending(
  writer: Pick<UIMessageStreamWriter, 'write'>,
): void {
  writer.write({ type: 'start' })
  writer.write({
    type: 'data-generation-pending',
    data: {},
    transient: true,
  })
  writer.write({ type: 'finish' })
}

async function enforceToolApprovalRateLimit(input: {
  event: RequestEvent
  userId: number
  responses: number
  logger: LoggerLike
}): Promise<void> {
  let result: Awaited<ReturnType<typeof consumeToolApprovalResponses>>

  try {
    result = await consumeToolApprovalResponses(
      useKV(),
      input.userId,
      input.responses,
    )
  } catch (exception) {
    input.logger.set({
      attributes: {
        toolApproval: {
          rateLimit: 'failed-closed',
          error: exceptionMessage(exception),
        },
      },
    })

    throw createError({
      message: 'Approval answers are unavailable right now',
      status: 503,
      why: 'The approval rate limit could not be checked',
      fix: 'Answer again in a moment',
    })
  }

  if (result.allowed) {
    return
  }

  input.event.res.headers.set('Retry-After', String(result.retryAfter))

  throw createError({
    message: 'Too many approval answers',
    status: 429,
    why: 'An account can answer at most 30 approvals a minute',
    fix: 'Wait a moment and answer again',
  })
}

function readResumeTools(tools: string[] | null): ChatSendBody['tools'] {
  return (tools ?? []).flatMap((storedTool) => {
    const parsed = chatToolSchema.safeParse(storedTool)

    return parsed.success && parsed.data !== 'image_generation'
      ? [parsed.data]
      : []
  })
}

/**
 * The tools of a continuation, with Run code added when the reply turned it
 * on (`request_run_code`): the stored user message keeps the tools the user
 * chose, so Run code lives only in this reply's continuations.
 */
function withRunCodeTool(
  tools: ChatSendBody['tools'],
  keepsRunCode: boolean,
): ChatSendBody['tools'] {
  return keepsRunCode && !tools.includes('code_execution')
    ? [...tools, 'code_execution']
    : tools
}

/**
 * A continuation the user stopped (or a retry took over) records no
 * result, so its claims would read as "still working" for the full claim
 * lease. Their lease ends now, and a retry of the same answers is told the
 * call was interrupted; claims that already recorded a result replay as
 * before. A failure is logged.
 */
async function expireStoppedContinuationClaims(input: {
  db: ReturnType<typeof useDb>
  claimIds: readonly string[]
  userId: number
  logger: { set: (fields: Record<string, unknown>) => void }
}): Promise<void> {
  try {
    const expiredClaims = await expireUnfinishedClaims(
      input.db,
      input.claimIds,
      input.userId,
    )

    input.logger.set({ attributes: { toolApproval: { expiredClaims } } })
  } catch (exception) {
    input.logger.set({
      attributes: {
        toolApproval: { expireClaimsError: exceptionMessage(exception) },
      },
    })
  }
}

/**
 * Whether a live run holds the generation lease of `key`. A lease of a run
 * the user stopped, or one whose holder missed its heartbeat window, does
 * not count: the request takes it over (`readGenerationLeaseState`).
 */
async function isGenerationLive(
  key: string,
  endedRunIds?: readonly string[],
): Promise<boolean> {
  const leaseState = await readGenerationLeaseState(useKV(), key, {
    stoppedRunIds: endedRunIds,
  })

  return leaseState.state === 'live'
}

/**
 * Everything a request that runs the next round of a long tool task checks
 * before it may do any work: the `tool-approvals` flag (a round runs on the
 * approval continuation's plumbing), the per-user answer limit (one unit),
 * the message (this chat's last message and an assistant message), its
 * generation lease, the round's claim (a round that already started once
 * is interrupted and never re-run; the claim itself is taken right before
 * the stream starts), and the budget part the reply ends with: below the
 * round limit, the round the client asked for is the next one, and nothing
 * in the reply waits for approval. Model, gateway, reasoning, connectors and
 * the Exa search level come from that part (written by the server, read from
 * D1), the tools from the turn's stored user message, never from the request
 * body. The round starts a fresh approval state that already counts the
 * connector and Besidka results the reply holds as taint.
 */
async function prepareToolRoundContinuation(input: {
  event: RequestEvent
  db: ReturnType<typeof useDb>
  userId: number
  chat: { id: string, messages: ContinuationChatRow[] }
  request: ToolRoundContinuationBody['continue']
  /** Runs that are known to have ended, so their lease does not count. */
  endedRunIds?: readonly string[]
  logger: LoggerLike
}): Promise<PreparedToolApprovalContinuation> {
  const { event, db, userId, chat, request, logger } = input
  const features = await resolveSendFeatures(
    event,
    ['tool-approvals'],
    null,
    logger,
  )

  if (!features.isFeatureActive('tool-approvals')) {
    throw createError({
      message: 'Not found',
      status: 404,
      why: 'Long tool tasks are not available for this account',
    })
  }

  await enforceToolApprovalRateLimit({ event, userId, responses: 1, logger })

  const turn = findContinuationTurn(chat.messages, request.messageId)

  logger.set({
    attributes: { toolRounds: { continuation: true, round: request.round } },
  })

  if (await isGenerationLive(
    generationInProgressKvKey(chat.id, request.messageId),
    input.endedRunIds,
  )) {
    return { response: createGenerationPendingResponse() }
  }

  const owner: ToolApprovalClaimOwner = {
    userId,
    chatPublicId: chat.id,
    messagePublicId: request.messageId,
  }
  const roundClaims = await findExistingClaims(
    db,
    [toolRoundClaimId(request.messageId, request.round)],
    owner,
  )

  if (roundClaims.length > 0) {
    throw createError({
      message: 'This round was interrupted',
      status: 409,
      code: TOOL_ROUND_STALE_CODE,
      why: 'The round already started once and did not finish',
      fix: 'Send a new message to go on',
    })
  }

  const budget = readEndingToolBudget(turn.assistant.parts)

  if (
    !budget
    || budget.round >= budget.maxRounds
    || budget.round + 1 !== request.round
    || hasAwaitingApprovalToolPart(turn.assistant.parts)
  ) {
    throw createError({
      message: 'This task cannot continue here',
      status: 409,
      code: TOOL_ROUND_STALE_CODE,
      why: 'The reply already continued, finished or reached its round limit',
      fix: 'Send a new message to go on',
    })
  }

  const gateway = budget.gateway === null
    ? null
    : z.enum(gatewayIds).safeParse(budget.gateway)
  const reasoning = z.enum(['off', 'low', 'medium', 'high'])
    .safeParse(budget.reasoning)

  if ((gateway && !gateway.success) || !reasoning.success) {
    throw createError({
      message: 'This task cannot continue here',
      status: 409,
      code: TOOL_ROUND_STALE_CODE,
      why: 'The reply used a gateway or setting that is no longer supported',
      fix: 'Send a new message to go on',
    })
  }

  const stashedResults = await loadTransientResults({
    kv: useKV(),
    owner,
    parts: turn.assistant.parts as UIMessage['parts'],
    logger,
  })
  const keepsRunCode = budget.reason === 'run-code'
    || hasTurnedOnRunCode(turn.assistant.parts as unknown[])

  return {
    resume: {
      owner,
      assistant: {
        id: turn.assistant.id,
        publicId: turn.assistant.publicId,
        parts: turn.assistant.parts as UIMessage['parts'],
        usage: (turn.assistant.usage ?? null) as MessageUsage | null,
      },
      loaded: {
        state: createToolRoundApprovalState(turn.assistant.parts),
        answers: [],
      },
      ...(stashedResults.size > 0 ? { stashedResults } : {}),
      round: request.round,
      ...(budget.reason === 'run-code' ? { runCode: true } : {}),
    },
    sendBody: {
      model: budget.model,
      gateway: gateway?.data,
      tools: withRunCodeTool(readResumeTools(turn.user.tools), keepsRunCode),
      reasoning: reasoning.data,
      exaSearchLevel: normalizeExaSearchLevel(budget.exaSearchLevel),
      webSearchMode: 'always',
      connectorIds: budget.connectorIds.slice(0, CONNECTORS_PER_SPACE),
      messages: [{
        id: turn.user.publicId ?? turn.user.id,
        role: 'user',
        parts: turn.user.parts as ChatSendBody['messages'][number]['parts'],
      }],
    },
  }
}

/**
 * The budget part a send ends with when it stopped on its step or call
 * budget while the model was still working with connector or Besidka
 * tools; null otherwise. It carries the round and the settings the next
 * round runs with.
 */
function decideToolBudgetPart(input: {
  hadError: boolean
  round: number
  toolLoopMaxSteps: number | undefined
  outcome: { stepsCount: number } | undefined
  approval: ReturnType<typeof createSendToolApproval>
  isPaused: boolean
  didRequestRunCode: boolean
  isHandedOver: boolean
  snapshot: Omit<ToolBudgetPartData, 'round' | 'maxRounds' | 'reason'>
  logger: LoggerLike
}): ToolBudgetPartData | null {
  const denials = input.approval.getDenials()
  const { counters } = input.approval.state
  const turnsOnRunCode = input.didRequestRunCode
    && !input.isPaused
    && !input.hadError
  const reason = turnsOnRunCode
    ? 'run-code'
    : resolveToolBudgetReason({
      isPaused: input.isPaused,
      hadError: input.hadError,
      reachedStepLimit: input.toolLoopMaxSteps !== undefined
        && (input.outcome?.stepsCount ?? 0) >= input.toolLoopMaxSteps,
      reachedCallLimit: (denials['connector-calls'] ?? 0) > 0
        || (denials['built-in-calls'] ?? 0) > 0,
      ranTaskTools: counters.connectorCalls + counters.builtInCalls > 0,
    }) ?? (input.isHandedOver && !input.isPaused && !input.hadError
      ? 'paused'
      : null)

  if (!reason) {
    return null
  }

  input.logger.set({
    attributes: { toolRounds: { round: input.round, budgetReason: reason } },
  })

  return {
    ...input.snapshot,
    round: input.round,
    maxRounds: TOOL_ROUNDS_PER_MESSAGE,
    reason,
  }
}

/**
 * Everything a request that answers approvals checks before it may do any
 * work, in this order: the `tool-approvals` flag (404 when off, like any
 * gated route), the per-user response limit, the answered message (it must
 * be this chat's last message and an assistant message), claims already
 * taken for the answered ids (read before any KV record, because the first
 * request deleted them: a duplicate waits while the message's generation
 * lease or a claim is live, reports an interruption when a claim lapsed or
 * the stored reply still waits, and otherwise replays the stored reply),
 * the generation lease of the message, and the stored turn
 * and pending records with their owners. The model, gateway, reasoning,
 * connectors and Exa search level come from the pending record snapshot and
 * the tools from the turn's stored user message, never from the request body.
 * Auto web search is skipped (`always` keeps the stored tools as they are).
 */
async function prepareToolApprovalContinuation(input: {
  event: RequestEvent
  db: ReturnType<typeof useDb>
  userId: number
  chat: { id: string, messages: ContinuationChatRow[] }
  request: ToolApprovalContinuationBody['approval']
  logger: LoggerLike
}): Promise<PreparedToolApprovalContinuation> {
  const { event, db, userId, chat, request, logger } = input
  const features = await resolveSendFeatures(
    event,
    ['tool-approvals'],
    null,
    logger,
  )

  if (!features.isFeatureActive('tool-approvals')) {
    throw createError({
      message: 'Not found',
      status: 404,
      why: 'Tool approvals are not available for this account',
    })
  }

  await enforceToolApprovalRateLimit({
    event,
    userId,
    responses: request.responses.length,
    logger,
  })

  const turn = findContinuationTurn(chat.messages, request.messageId)
  const owner: ToolApprovalClaimOwner = {
    userId,
    chatPublicId: chat.id,
    messagePublicId: request.messageId,
  }
  const approvalIds = request.responses.map(response => response.approvalId)
  const claims = await findExistingClaims(db, approvalIds, owner)

  logger.set({
    attributes: {
      toolApproval: {
        continuation: true,
        responses: request.responses.length,
        existingClaims: claims.length,
      },
    },
  })

  const generatingKey = generationInProgressKvKey(chat.id, request.messageId)

  if (claims.length > 0) {
    if (await isGenerationLive(generatingKey)) {
      return { response: createGenerationPendingResponse() }
    }

    const duplicate = classifyDuplicateContinuation(claims)

    if (duplicate === 'in-progress') {
      return { response: createGenerationPendingResponse() }
    }

    if (
      duplicate === 'interrupted'
      || hasAwaitingApprovalToolPart(turn.assistant.parts)
    ) {
      throw createInterruptedError()
    }

    return {
      response: createUIMessageStreamResponse({
        stream: createUIMessageStream({
          execute({ writer }) {
            const chunks = buildContinuationReplayChunks({
              publicId: request.messageId,
              parts: turn.assistant.parts as UIMessage['parts'],
              answeredApprovalIds: new Set(approvalIds),
            })

            for (const chunk of chunks) {
              writer.write(chunk)
            }
          },
        }),
      }),
    }
  }

  if (await isGenerationLive(generatingKey)) {
    return { response: createGenerationPendingResponse() }
  }

  const loaded = await loadContinuation({
    kv: useKV(),
    owner,
    responses: request.responses,
    assistantParts: turn.assistant.parts,
  })
  const snapshot = loaded.answers[0]!.record.snapshot
  const gateway = snapshot.gateway === null
    ? null
    : z.enum(gatewayIds).safeParse(snapshot.gateway)

  if (gateway && !gateway.success) {
    throw createError({
      message: 'This approval expired',
      status: 409,
      why: 'The paused send used a gateway that is no longer supported',
      fix: 'Ask again',
    })
  }

  const stashInput = {
    kv: useKV(),
    owner,
    parts: turn.assistant.parts as UIMessage['parts'],
    logger,
  }
  const stashedResults = new Map([
    ...await loadGoogleToolResults(stashInput),
    ...await loadTransientResults(stashInput),
  ])
  const turnsOnRunCode = loaded.answers.some((answer) => {
    return answer.response.approved
      && isRunCodeRequestToolName(answer.record.toolName)
  })
  const keepsRunCode = turnsOnRunCode
    || hasTurnedOnRunCode(turn.assistant.parts as unknown[])

  return {
    resume: {
      owner,
      assistant: {
        id: turn.assistant.id,
        publicId: turn.assistant.publicId,
        parts: turn.assistant.parts as UIMessage['parts'],
        usage: (turn.assistant.usage ?? null) as MessageUsage | null,
      },
      loaded,
      ...(stashedResults.size > 0 ? { stashedResults } : {}),
      ...(turnsOnRunCode ? { runCode: true } : {}),
    },
    sendBody: {
      model: snapshot.model,
      gateway: gateway?.data,
      tools: withRunCodeTool(readResumeTools(turn.user.tools), keepsRunCode),
      reasoning: snapshot.reasoning,
      exaSearchLevel: normalizeExaSearchLevel(snapshot.exaSearchLevel),
      webSearchMode: 'always',
      connectorIds: snapshot.connectorIds,
      messages: [{
        id: turn.user.publicId ?? turn.user.id,
        role: 'user',
        parts: turn.user.parts as ChatSendBody['messages'][number]['parts'],
      }],
    },
  }
}

/**
 * Removes the turn record once a continuation finished without a new pause,
 * and the Google tool result bodies stashed for the paused message
 * (`deleteGoogleToolResults`): nothing in the turn waits any more. The kept
 * search text goes too, unless the reply goes on in another round, which
 * reads it again (`deletesTransientResults`). A failure is logged; the
 * records expire within 24 hours and the pending ids are already claimed.
 */
async function deleteResumedTurn(
  messagePublicId: string,
  resumedParts: readonly unknown[],
  deletesTransientResults: boolean,
  logger: LoggerLike,
): Promise<void> {
  const kv = useKV()

  if (deletesTransientResults) {
    await deleteTransientResults({
      kv,
      messagePublicId,
      parts: resumedParts,
      logger,
    })
  }

  await deleteGoogleToolResults({
    kv,
    messagePublicId,
    parts: resumedParts,
    logger,
  })

  try {
    await deleteToolApprovalTurn(kv, messagePublicId)
  } catch (exception) {
    logger.set({
      attributes: {
        toolApproval: {
          turnDelete: 'failed',
          error: exceptionMessage(exception),
        },
      },
    })
  }
}

/**
 * Keeps the search text a reply found for its next round
 * (`buildTransientResultStash`), because the stored reply holds references
 * only. A failure is logged and costs only the text: the next round tells
 * the model to search again.
 */
async function keepResultsForNextRound(input: {
  kv: ReturnType<typeof useKV>
  userId: number
  chatPublicId: string
  messagePublicId: string
  parts: readonly unknown[]
  logger: LoggerLike
}): Promise<void> {
  try {
    const entries = await buildTransientResultStash(input, input.parts)

    await putToolApprovalResults(input.kv, entries)
  } catch (exception) {
    input.logger.set({
      attributes: {
        toolRounds: {
          resultStash: 'failed',
          error: exceptionMessage(exception),
        },
      },
    })
  }
}

/**
 * A new user message ends every approval and every unfinished round still
 * waiting in the chat: the pending, turn and result records the per-chat
 * index lists are deleted, so a stale request can never be answered later.
 * A failure is logged and does not stop the send; the records expire within
 * 24 hours.
 */
async function expirePendingToolApprovals(
  chatPublicId: string,
  logger: { set: (fields: Record<string, unknown>) => void },
): Promise<void> {
  try {
    const { keysDeleted } = await deleteToolApprovalChatRecords(
      useKV(),
      chatPublicId,
    )

    logger.set({ attributes: { toolApproval: { expired: keysDeleted } } })
  } catch (exception) {
    logger.set({
      attributes: {
        toolApproval: {
          expire: 'failed',
          error: exceptionMessage(exception),
        },
      },
    })
  }
}

async function recordPendingToolApprovals(input: {
  kv: ReturnType<typeof useKV>
  db: ReturnType<typeof useDb>
  userId: number
  chatPublicId: string
  messagePublicId: string
  approval: ReturnType<typeof createSendToolApproval>
  collector: ReturnType<typeof createToolApprovalStreamCollector>
  snapshot: Parameters<typeof recordToolApprovalPause>[0]['snapshot']
  hashArgs: ReturnType<typeof createConnectorArgsHasher>
  pausedParts: readonly unknown[]
  logger: { set: (fields: Record<string, unknown>) => void }
}): Promise<void> {
  const collected = input.collector.getCollected()

  try {
    const owner = {
      userId: input.userId,
      chatPublicId: input.chatPublicId,
      messagePublicId: input.messagePublicId,
    }
    const stash = await buildGoogleResultStash(owner, input.pausedParts)
    const transientResults = await buildTransientResultStash(
      owner,
      input.pausedParts,
    )

    if (stash.oversized > 0) {
      input.logger.set({
        attributes: { googleTools: { oversized: stash.oversized } },
      })
    }

    const { written } = await recordToolApprovalPause({
      kv: input.kv,
      userId: input.userId,
      chatPublicId: input.chatPublicId,
      messagePublicId: input.messagePublicId,
      approval: input.approval,
      collected,
      stepCount: input.collector.getStepCount(),
      snapshot: input.snapshot,
      resultStash: [...stash.entries, ...transientResults],
      auditPending: async (pending) => {
        const connector = pending.pending.entry.connector

        if (!connector) {
          return null
        }

        return await auditConnectorCall(input.db, input.hashArgs, {
          userId: input.userId,
          connectorId: connector.id,
          connectorHost: connector.host,
          organizationConnectorId: connector.organizationConnectorId,
          chatPublicId: input.chatPublicId,
          toolName: connector.remoteToolName,
          args: pending.input,
          resultBytes: 0,
          outcome: 'pending',
          approval: 'pending',
          durationMs: 0,
        }, input.logger)
      },
      settleFailedAudit: async (auditCallId) => {
        try {
          await settleConnectorToolCall(input.db, input.userId, auditCallId, {
            outcome: 'error',
            approval: 'denied',
            resultBytes: 0,
            durationMs: 0,
          })
        } catch (exception) {
          input.logger.set({
            attributes: {
              toolApproval: {
                auditSettle: 'failed',
                error: exceptionMessage(exception),
              },
            },
          })
        }
      },
      logger: input.logger,
    })

    input.logger.set({
      attributes: {
        toolApproval: {
          paused: true,
          requested: collected.length,
          recorded: written,
        },
      },
    })
  } catch (exception) {
    input.logger.set({
      attributes: {
        toolApproval: {
          paused: true,
          turnWrite: 'failed',
          error: exceptionMessage(exception),
        },
      },
    })
  }
}

function countCarriedFileParts(modelContextMessages: UIMessage[]): number {
  const userMessages = modelContextMessages.filter((message) => {
    return message.role === 'user'
  })

  return userMessages.slice(0, -1).reduce((total, message) => {
    return total + message.parts.filter(part => part.type === 'file').length
  }, 0)
}

const FILE_BYTES_PER_ESTIMATED_TOKEN = 4
const MAX_BINARY_FILE_TOKENS = KNOWLEDGE_LIMITS.nativePdfPageTokens * 10
const BASE64_BYTES_PER_CHARACTER = 3 / 4

interface StoredKnowledgeMessage {
  role: string
  publicId: string | null
  parts: UIMessage['parts']
  usage: MessageUsage | null
}

interface SendKnowledgeData {
  ownerId: number
  projectId: number
  data: KnowledgeSendData
}

interface SendKnowledge {
  context: ProjectKnowledgeContext
  mediaTurns: UIMessage[]
  excerpts: string | null
}

function estimateTextTokens(
  text: string,
  family: KnowledgeTokenFamily,
): number {
  return estimateKnowledgeTextTokens(countKnowledgeChars(text), family)
}

function readFilePartBytes(
  url: string,
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  if (url.startsWith('data:')) {
    const encodedStart = url.indexOf(',') + 1

    return Math.floor((url.length - encodedStart) * BASE64_BYTES_PER_CHARACTER)
  }

  const storageKey = extractStorageKeyFromFileUrl(url)

  return storageKey ? fileSizesByStorageKey.get(storageKey) ?? 0 : 0
}

/**
 * The bytes of a PDF or an Office file say little about its tokens: a scan of
 * a few pages can have 10 MB. Such a file counts at most as a ten page PDF,
 * so one large file never cuts a chat or pushes the always included project
 * items out of a message by itself.
 */
function estimatePartTokens(
  part: UIMessage['parts'][number],
  family: KnowledgeTokenFamily,
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  if (part.type === 'text') {
    return estimateTextTokens(part.text, family)
  }

  if (part.type !== 'file') {
    return 0
  }

  if (part.mediaType.startsWith('image/')) {
    return KNOWLEDGE_LIMITS.imageTokens
  }

  const tokens = Math.ceil(
    readFilePartBytes(part.url, fileSizesByStorageKey)
    / FILE_BYTES_PER_ESTIMATED_TOKEN,
  )

  return part.mediaType.startsWith('text/')
    ? tokens
    : Math.min(tokens, MAX_BINARY_FILE_TOKENS)
}

function estimateNewMessageTokens(
  parts: UIMessage['parts'],
  family: KnowledgeTokenFamily,
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  return parts.reduce((total, part) => {
    return total + estimatePartTokens(part, family, fileSizesByStorageKey)
  }, 0)
}

function readMessageTexts(messages: UIMessage[]): string[] {
  return messages.flatMap((message) => {
    return message.parts.flatMap((part) => {
      return part.type === 'text' ? [part.text] : []
    })
  })
}

function estimateFilePartTokens(
  messages: ReadonlyArray<{ parts: UIMessage['parts'] }>,
  family: KnowledgeTokenFamily,
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  return messages.reduce((total, message) => {
    return total + message.parts.reduce((messageTotal, part) => {
      return part.type === 'file'
        ? messageTotal
        + estimatePartTokens(part, family, fileSizesByStorageKey)
        : messageTotal
    }, 0)
  }, 0)
}

function estimateEarlierMessagesTokens(
  messages: UIMessage[],
  family: KnowledgeTokenFamily,
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  return estimateHistoryTokens({
    texts: readMessageTexts(messages),
    family,
  }) + estimateFilePartTokens(messages, family, fileSizesByStorageKey)
}

function resolveUsageTokenFamily(usage: MessageUsage): KnowledgeTokenFamily {
  const gateway = gatewayIds.some((candidateGatewayId) => {
    return keyProviderIdForGateway(candidateGatewayId) === usage.provider
  })

  return resolveKnowledgeTokenFamily({
    providerId: usage.provider,
    modelId: usage.model,
    gateway,
  })
}

/**
 * The measured history of design 5.5, read from the newest assistant
 * message only: an older one would under-count the turns after it. User
 * turns stored after that message (unanswered or failed sends, other than
 * the message being sent now) were not part of the measured input, so their
 * estimate is added on top. Old messages without the per-step fields, and a
 * previous send on another token family, take the estimated path (`null`).
 */
function readMeasuredHistoryTokens(input: {
  chatMessages: ReadonlyArray<StoredKnowledgeMessage>
  newMessageId: string
  family: KnowledgeTokenFamily
  fileSizesByStorageKey: ReadonlyMap<string, number>
}): number | null {
  const assistantIndex = input.chatMessages.findLastIndex((message) => {
    return message.role === 'assistant'
  })
  const usage = input.chatMessages[assistantIndex]?.usage

  if (
    !usage
    || usage.firstStepInputTokens === undefined
    || usage.lastStepOutputTokens === undefined
    || resolveUsageTokenFamily(usage) !== input.family
  ) {
    return null
  }

  const measuredTokens = measuredHistoryTokens({
    inputTokens: usage.firstStepInputTokens,
    outputTokens: usage.lastStepOutputTokens,
    knowledgeTokens: usage.knowledgeTokens ?? 0,
  })

  if (measuredTokens === null) {
    return null
  }

  const unmeasuredMessages = input.chatMessages
    .slice(assistantIndex + 1)
    .filter(message => message.publicId !== input.newMessageId)

  return measuredTokens + unmeasuredMessages.reduce((total, message) => {
    return total + estimateNewMessageTokens(
      message.parts,
      input.family,
      input.fileSizesByStorageKey,
    )
  }, 0)
}

type ScheduleBackgroundWork = (promise: Promise<unknown>) => void

const KNOWLEDGE_REPAIR_THROTTLE_SECONDS = 600

function knowledgeRepairThrottleKey(projectId: number): string {
  return `knowledge:repair:${projectId}`
}

async function takeKnowledgeRepairThrottle(
  projectId: number,
): Promise<boolean> {
  const kv = useKV()
  const key = knowledgeRepairThrottleKey(projectId)

  if (await kv.get(key)) {
    return false
  }

  await kv.put(key, '1', {
    expirationTtl: KNOWLEDGE_REPAIR_THROTTLE_SECONDS,
  })

  return true
}

async function repairKnowledgePack(input: {
  userId: number
  projectId: number
  logger: LoggerLike
}): Promise<void> {
  try {
    const isAllowed = await takeKnowledgeRepairThrottle(input.projectId)

    if (!isAllowed) {
      input.logger.set({
        attributes: { knowledge: { packRepair: { skipped: 'throttled' } } },
      })

      return
    }

    await commitKnowledgeChange(input)
  } catch (exception) {
    input.logger.set({
      attributes: {
        knowledge: { packRepair: { error: exceptionMessage(exception) } },
      },
    })
  }
}

/**
 * Keeps the project's knowledge pack healthy without ever delaying a send.
 * A pack behind `knowledge_version` is rebuilt through `waitUntil`, while
 * this send reads the previous pack. When the pointer says the pack is fresh
 * but the object reads back as null (missing, corrupt or oversize), the
 * returned `loadPack` schedules one repair: `ensureKnowledgePackFresh` would
 * no-op on a fresh pointer, so the repair is a version bump plus a build
 * under K1's lease, throttled to one per project per ten minutes through KV
 * (a KV failure skips the repair). Without `waitUntil` nothing is scheduled.
 */
function scheduleKnowledgePackMaintenance(input: {
  data: KnowledgeSendData
  userId: number
  projectId: number
  scheduleBackgroundWork: ScheduleBackgroundWork | undefined
  logger: LoggerLike
}): KnowledgeSendData {
  const { data, scheduleBackgroundWork } = input
  const { version, packVersion } = data.state
  const maintenanceInput = {
    userId: input.userId,
    projectId: input.projectId,
    logger: input.logger,
  }

  if (!scheduleBackgroundWork || version <= 0) {
    return data
  }

  if (packVersion === null || packVersion < version) {
    scheduleBackgroundWork(ensureKnowledgePackFresh(maintenanceInput))

    return data
  }

  let isRepairScheduled = false

  return {
    ...data,
    loadPack: async () => {
      const pack = await data.loadPack()

      if (!pack && !isRepairScheduled) {
        isRepairScheduled = true
        scheduleBackgroundWork(repairKnowledgePack(maintenanceInput))
      }

      return pack
    },
  }
}

async function prepareKnowledgeMediaTurns(
  parts: KnowledgeMediaFilePart[],
  logger: LoggerLike,
): Promise<UIMessage[]> {
  const mediaTurns = buildKnowledgeMediaTurns(parts)

  if (mediaTurns.length === 0) {
    return []
  }

  try {
    const { messages, missingFiles } = await convertFilesForAI(mediaTurns)
    const [mediaTurn, replyTurn] = messages
    const attachedCount = mediaTurn?.parts.filter((part) => {
      return part.type === 'file'
    }).length ?? 0

    logger.set({
      attributes: {
        knowledge: {
          mediaAttached: attachedCount,
          mediaMissing: missingFiles.length,
        },
      },
    })

    if (!mediaTurn || !replyTurn || attachedCount === 0) {
      return []
    }

    return [mediaTurn, replyTurn]
  } catch (exception) {
    logger.set({
      attributes: { knowledge: { error: exceptionMessage(exception) } },
    })

    return []
  }
}

async function prepareKnowledgeExcerpts(
  context: ProjectKnowledgeContext,
  userText: string,
  resolveRerankModel: JevRerankModelResolver,
  logger: LoggerLike,
): Promise<string | null> {
  try {
    const searcher = await context.getSearcher()

    if (!searcher) {
      return null
    }

    const { hits } = await searchKnowledgeWithRerank({
      searcher,
      search: {
        query: userText,
        strict: true,
        excludeItemIds: context.includedItemIds,
      },
      keepAtLeast: KNOWLEDGE_LIMITS.preRetrievalMaxChunks,
      resolveRerankModel,
      logger,
    })
    const excerpts = buildKnowledgeExcerpts({ searcher, userText, hits })

    logger.set({
      attributes: { knowledge: { preRetrieval: excerpts !== null } },
    })

    return excerpts
  } catch (exception) {
    logger.set({
      attributes: { knowledge: { error: exceptionMessage(exception) } },
    })

    return null
  }
}

function estimateTurnTokens(
  messages: UIMessage[],
  family: KnowledgeTokenFamily,
  fileSizesByStorageKey: ReadonlyMap<string, number>,
): number {
  return messages.flatMap(message => message.parts).reduce((total, part) => {
    return total + estimatePartTokens(part, family, fileSizesByStorageKey)
  }, 0)
}

/**
 * The history this send gives the model: the oldest turns are left out when
 * the chat, the instructions, the tools and the room for project knowledge do
 * not fit the context window together (BES-221). It is an estimate with the
 * token factors of the knowledge budget. On a key of the site it counts the
 * same way as the limit of a free request (BES-802).
 */
function fitSendHistory(input: {
  messagesForAI: UIMessage[]
  model: KnowledgeSendModel
  chatInstructions: string | undefined
  artifactContextBlock: string | null
  toolGroupCount: number
  knowledgeReserveTokens: number
  resumedParts: UIMessage['parts'] | null
  fileSizesByStorageKey: ReadonlyMap<string, number>
  isFreeSend: boolean
  logger: LoggerLike
}): HistoryBudgetResult {
  const { contextWindow } = input.model
  const family = resolveKnowledgeTokenFamily(input.model)

  function countTokens(text: string): number {
    return input.isFreeSend
      ? countFreeTextTokens(text)
      : estimateTextTokens(text, family)
  }

  const resumedTokens = input.resumedParts
    ? countTokens(JSON.stringify(input.resumedParts))
    : 0
  const result = fitHistoryToContextWindow({
    messages: input.messagesForAI,
    contextWindow,
    reservedOutputTokens: computeReservedOutputTokens(
      input.model.maxOutputTokens,
    ),
    otherTokens: countTokens(input.chatInstructions ?? '')
      + countTokens(input.artifactContextBlock ?? '')
      + KNOWLEDGE_BUDGET.toolGroupTokens * input.toolGroupCount
      + input.knowledgeReserveTokens,
    extraTokens: resumedTokens,
    estimateTokens: (turn) => {
      return input.isFreeSend
        ? countFreeTurnTokens(turn, input.model)
        : estimateTurnTokens(turn, family, input.fileSizesByStorageKey)
    },
  })
  const { omittedMessages, omittedTokens } = result

  if (omittedMessages > 0) {
    input.logger.set({
      attributes: {
        historyBudget: { contextWindow, omittedMessages, omittedTokens },
      },
    })
  }

  return result
}

type SendKnowledgeProject = { id: string, userId: number } | null

/**
 * The knowledge rows of the chat's project, read once for both the history
 * cut and the knowledge context. `null` for a chat outside a project and for
 * a project without knowledge. The files of a shared project are found by its
 * owner, whoever sends (BES-823). It never throws.
 */
async function loadSendKnowledgeData(
  project: SendKnowledgeProject,
  logger: LoggerLike,
): Promise<SendKnowledgeData | null> {
  const projectId = project ? safeDecodePublicId(project.id) : null

  if (project === null || projectId === null) {
    return null
  }

  const data = await loadKnowledgeSendData({
    userId: project.userId,
    projectId,
    logger,
  })

  return data ? { ownerId: project.userId, projectId, data } : null
}

function resolveKnowledgeReserveTokens(
  project: SendKnowledgeProject,
  knowledge: SendKnowledgeData | null,
  model: KnowledgeSendModel,
): number {
  if (knowledge) {
    return estimateKnowledgeReserveTokens(knowledge.data.items, model)
  }

  return project === null
    ? 0
    : computeKnowledgeBudget(model.contextWindow).budgetTokens
}

/**
 * Everything project knowledge adds to one send: the resolved context, the
 * converted media turns and the pre-retrieval excerpts. `null` for a chat
 * outside a project, a project without knowledge, or any failure, which is
 * logged as `attributes.knowledge.error` and never fails the send.
 */
async function resolveSendKnowledge(input: {
  knowledgeData: SendKnowledgeData | null
  model: KnowledgeSendModel
  toolsAllowed: boolean
  newMessageParts: UIMessage['parts']
  chatMessages: ReadonlyArray<StoredKnowledgeMessage>
  earlierMessages: UIMessage[]
  /** The last answer may have been measured with turns that are gone now. */
  isHistoryCut: boolean
  fileSizesByStorageKey: ReadonlyMap<string, number>
  baseInstructions: string | undefined
  toolGroupCount: number
  userMessageText: string | null
  newMessageId: string
  resolveRerankModel: JevRerankModelResolver
  scheduleBackgroundWork: ScheduleBackgroundWork | undefined
  logger: LoggerLike
}): Promise<SendKnowledge | null> {
  if (!input.knowledgeData) {
    return null
  }

  const { ownerId, projectId, data } = input.knowledgeData

  try {
    input.logger.set({
      attributes: {
        knowledge: {
          packStale: data.state.packVersion !== data.state.version,
        },
      },
    })

    const family = resolveKnowledgeTokenFamily(input.model)
    const context = await resolveProjectKnowledgeContext({
      data: scheduleKnowledgePackMaintenance({
        data,
        userId: ownerId,
        projectId,
        scheduleBackgroundWork: input.scheduleBackgroundWork,
        logger: input.logger,
      }),
      model: input.model,
      toolsAllowed: input.toolsAllowed,
      messageTokens: estimateNewMessageTokens(
        input.newMessageParts,
        family,
        input.fileSizesByStorageKey,
      ),
      measuredHistoryTokens: input.isHistoryCut
        ? null
        : readMeasuredHistoryTokens({
          chatMessages: input.chatMessages,
          newMessageId: input.newMessageId,
          family,
          fileSizesByStorageKey: input.fileSizesByStorageKey,
        }),
      previousMode: readPreviousKnowledgeMode(input.chatMessages),
      estimated: {
        systemTokens: estimateTextTokens(input.baseInstructions ?? '', family),
        historyTokens: estimateEarlierMessagesTokens(
          input.earlierMessages,
          family,
          input.fileSizesByStorageKey,
        ),
        toolTokens: KNOWLEDGE_BUDGET.toolGroupTokens * input.toolGroupCount,
      },
      logger: input.logger,
    })
    const mediaTurns = await prepareKnowledgeMediaTurns(
      context.mediaParts,
      input.logger,
    )
    const excerpts = context.preRetrieval && input.userMessageText
      ? await prepareKnowledgeExcerpts(
        context,
        input.userMessageText,
        input.resolveRerankModel,
        input.logger,
      )
      : null

    return { context, mediaTurns, excerpts }
  } catch (exception) {
    input.logger.set({
      attributes: { knowledge: { error: exceptionMessage(exception) } },
    })

    return null
  }
}

/**
 * The AI SDK continues the last message when `originalMessages` ends on an
 * assistant turn. A user message that is only an attached skill is dropped
 * from the model context, so the list could end on the previous answer and
 * the reply would be merged into it. A stub user turn keeps the reply a new
 * message; it is never sent anywhere.
 */
function endOriginalMessagesOnUserTurn(
  messages: UIMessage[],
  userMessageId: string,
): UIMessage[] {
  if (messages.at(-1)?.role !== 'assistant') {
    return messages
  }

  return [...messages, { id: userMessageId, role: 'user', parts: [] }]
}

/**
 * The model-facing turns with project knowledge applied: the media turns
 * lead the history, so `buildMessagesForModel` still enforces Google's
 * leading-user rule and strict alternation over the combined array, and the
 * pre-retrieval excerpts go into a copy of the current user turn. Neither
 * ever reaches `messagesForAI`, which backs `originalMessages`, nor the
 * persisted user message.
 */
function buildKnowledgeAwareMessagesForModel(input: {
  messagesForAI: UIMessage[]
  modelProviderId: string | undefined
  mediaTurns: UIMessage[]
  excerpts: string | null
  skillInvocationBlock?: string | null
  userMessageId?: string
}): UIMessage[] {
  const combinedHistory = input.mediaTurns.length > 0
    ? [...input.mediaTurns, ...input.messagesForAI]
    : input.messagesForAI
  const history = input.skillInvocationBlock && input.userMessageId
    ? appendTextAsLastUserTurn(
      combinedHistory,
      input.skillInvocationBlock,
      input.userMessageId,
    )
    : combinedHistory
  const messagesForModel = buildMessagesForModel(
    history,
    input.modelProviderId,
  )

  if (!input.excerpts) {
    return messagesForModel
  }

  return appendTextToLastUserTurn(messagesForModel, input.excerpts)
}

/**
 * `web_search_brave` and `web_search_exa` are resolved by this route itself,
 * after the provider/gateway fork, from the user's own Brave/Exa key — they
 * are never part of what a curated `Model` advertises in `model.tools` nor of
 * what a gateway's `GATEWAY_TOOL_POLICY` can allow or deny. Both capability
 * gates therefore filter them out first and validate only the tools their
 * respective catalogs actually describe.
 */
function isProviderResolvedTool(tool: ModelTool): boolean {
  return !isExternalWebSearchTool(tool)
}

/**
 * The steps of a request sent through `omitPromptCacheControl()`, so the cost
 * estimate counts no cache writes for them.
 */
function withoutStepCacheWrites(
  steps: readonly SearchAnswerContinuationStep[],
  modelId: string,
): SearchAnswerContinuationStep[] {
  return steps.map(({ usage, providerMetadata, content, warnings }) => {
    return {
      usage: withOmittedCacheWrites(usage, modelId),
      providerMetadata,
      content,
      warnings,
    }
  })
}

/**
 * The steps of the main loop, with no cache writes counted for the step that
 * `createToolLoopPrepareStep()` sent with the writes switched off.
 */
function withoutOmittedStepCacheWrites(
  steps: readonly SearchAnswerContinuationStep[],
  cacheWritesOffStepIndex: number | undefined,
  modelId: string,
): SearchAnswerContinuationStep[] {
  return steps.map((step, index) => {
    return index === cacheWritesOffStepIndex
      ? withoutStepCacheWrites([step], modelId)[0] ?? step
      : step
  })
}

/**
 * The SDK's own total is empty when the loop ended on an error or a dropped
 * stream, although earlier steps were already billed, so recorded steps win
 * whenever they carry any usage.
 */
function resolveLoopUsage(
  totalUsage: LanguageModelUsage,
  steps: readonly SearchAnswerContinuationStep[],
): LanguageModelUsage {
  const stepsUsage = sumLanguageModelUsages(steps.map(step => step.usage))
  const hasStepsUsage = stepsUsage.inputTokens !== undefined
    || stepsUsage.outputTokens !== undefined
    || stepsUsage.totalTokens !== undefined

  return hasStepsUsage ? stepsUsage : totalUsage
}

/**
 * The billed cost one gateway reported for one step, whichever gateway ran
 * it. OpenRouter puts a number at `openrouter.usage.cost`; Vercel puts a
 * decimal string at `gateway.cost`. The two namespaces are disjoint and a
 * direct-provider send carries neither, so this is safe to call on any
 * `providerMetadata`. Cloudflare has no cost field at all and is priced by
 * estimate instead (see `resolveLiveGatewayCost`).
 */
function readGatewayReportedCost(
  providerMetadata: unknown,
): number | undefined {
  return readOpenRouterCost(providerMetadata)
    ?? readVercelGatewayCost(providerMetadata)
}

/**
 * Sums the per-step gateway-reported cost across every step of one send.
 *
 * Each AI SDK step is its own `doStream()` call — a separate gateway request
 * with its own generation id and its own billed cost — so a multi-step send
 * reports N independent costs that must be added, never last-wins. For the
 * single-step sends that are the only ones reachable without a
 * `withFollowUpTurn()` tool, the sum of one element is exactly the value a
 * `finalStep`-only read would produce.
 *
 * Stays `undefined` (never 0) when no step reported a cost, so an unpriced
 * send omits `totalCost` instead of displaying a fabricated free generation.
 */
function sumGatewayReportedStepCosts(
  steps: readonly { providerMetadata?: unknown }[] | undefined,
): number | undefined {
  if (!steps) {
    return undefined
  }

  let total: number | undefined

  for (const step of steps) {
    const stepCost = readGatewayReportedCost(step.providerMetadata)

    if (stepCost === undefined) {
      continue
    }

    total = (total ?? 0) + stepCost
  }

  return total
}

/**
 * Resolves the one gateway cost figure that's genuinely available at
 * generation-finish time, shared by the live streamed metadata
 * (`messageMetadata`'s finish branch) and the persisted DB write
 * (`persistAssistantMessageFromStream`) so both paths agree. `steps` is
 * whichever per-step collection that caller already holds — live from the
 * `finish-step` chunks gathered in `finishedSteps`, persisted from
 * `result.steps` — and is only ever folded on a gateway branch, so a
 * direct-provider send never touches gateway cost machinery at all.
 *
 * OpenRouter and Vercel both report their billed cost synchronously in the
 * step's `providerMetadata` — never estimated. Vercel's is the same figure
 * its async `getGenerationInfo()` returns, verified against the live API, so
 * `persistVercelGenerationCost` is now only a fallback for a response that
 * omits the field rather than the primary source it originally was.
 * Cloudflare has no per-request cost of either kind, so its figure is a
 * token-based estimate from the catalog's per-token `pricing` (see
 * `estimateGatewayMessageCost`), flagged `costEstimated: true`. A catalog
 * miss leaves it unset — no fallback number is ever guessed.
 * Direct-provider sends (`gatewayId` undefined) also resolve to `undefined`,
 * leaving their existing `inputCost`/`outputCost` split untouched.
 */
function resolveLiveGatewayCost(input: {
  gatewayId: GatewayId | undefined
  steps: readonly { providerMetadata?: unknown }[] | undefined
  pricing: GatewayModel['pricing'] | undefined
  usage: LanguageModelUsage
}): { totalCost: number, costEstimated: boolean } | undefined {
  if (input.gatewayId === 'openrouter' || input.gatewayId === 'vercel') {
    const totalCost = sumGatewayReportedStepCosts(input.steps)

    return totalCost === undefined
      ? undefined
      : { totalCost, costEstimated: false }
  }

  if (input.gatewayId === 'cloudflare' && input.pricing) {
    const totalCost = estimateGatewayMessageCost(
      { pricing: input.pricing },
      {
        inputTokens: input.usage.inputTokens ?? 0,
        outputTokens: input.usage.outputTokens ?? 0,
      },
    )

    return totalCost === undefined
      ? undefined
      : { totalCost, costEstimated: true }
  }

  return undefined
}

/**
 * THE DOUBLE-COUNT GUARD. A gateway's own web search — OpenRouter's
 * `plugins: [{ id: 'web' }]` and Vercel's `client.tools.perplexitySearch()`,
 * both reached through the shared `web_search` tool on a gateway send — is
 * billed *inside* the blended figure that gateway reports, which this route
 * persists as `MessageUsage.totalCost`. Recording a `searchCost` for the same
 * fee would charge the user twice on screen: `sumMessageCosts()` in
 * `shared/utils/message-metadata.ts` adds `getPerMessageCost()` (which
 * prefers `totalCost`) and `getPerMessageSearchCost()` as independent terms.
 * So this returns `undefined` outright for that combination rather than
 * letting the outcome depend on whichever `resolveSearchUsage()` branch
 * happened to run.
 *
 * Brave and Exa are the opposite case and must keep their own line: the user
 * pays those vendors directly on their own key, the gateway never sees that
 * charge, and comparing a Brave/Exa `searchCost` against a native one is the
 * whole point of the cost accounting. So a `web_search_brave` /
 * `web_search_exa` turn resolves normally even when routed through a gateway.
 *
 * A search the user approved on a card runs before the continuation's first
 * step, so its result is not in `steps`; `approvedToolResults` adds it as
 * one more step so its unit and cost are still recorded (BES-630).
 */
function resolveUnbundledSearchUsage(input: {
  gatewayId: GatewayId | undefined
  providerId: string
  modelId: string
  steps: ReadonlyArray<WebSearchStep>
  approvedToolResults?: readonly ApprovedToolResult[]
  rates: SearchRates
  externalSearchProvider: ExternalSearchProviderId | undefined
  exaSearchLevel: ExaSearchLevel
}): SearchUsage | undefined {
  if (input.gatewayId && !input.externalSearchProvider) {
    return undefined
  }

  return resolveSearchUsage({
    providerId: input.providerId,
    modelId: input.modelId,
    steps: input.approvedToolResults?.length
      ? [{ content: input.approvedToolResults }, ...input.steps]
      : input.steps,
    rates: input.rates,
    externalSearchProvider: input.externalSearchProvider,
    exaSearchLevel: input.exaSearchLevel,
  })
}

// Dollars spent on a single generation, derived from the same per-1M-token
// pricing `buildMessageUsage()` uses for persisted/streamed usage. Returns
// undefined when the usage is incomplete or the model has no known price, so
// callers omit `ai.cost` rather than logging a misleading 0.
function computeModelCost(
  modelId: string,
  providerId: string,
  usage: LanguageModelUsage,
  steps: readonly SearchAnswerContinuationStep[],
): number | undefined {
  const messageUsage = buildMessageUsage(
    usage,
    modelId,
    providerId,
    undefined,
    steps.map(step => step.usage),
  )

  if (!messageUsage || messageUsage.inputCost === undefined) {
    return undefined
  }

  return messageUsage.inputCost + (messageUsage.outputCost ?? 0)
}

// Dollar cost of the image this turn's `generate_image` tool call actually
// produced, read from the persisted tool part: `output.model` is the exact
// image model used, `input.aspectRatio` is the size it was generated at.
// Returns undefined when no image was generated, the tool call failed, or
// the model has no known price — never fabricated as 0.
function getGeneratedImageCostFromParts(
  parts: UIMessage['parts'],
): number | undefined {
  for (const part of parts) {
    if (
      part.type !== 'tool-generate_image'
      || part.state !== 'output-available'
    ) {
      continue
    }

    const output = part.output

    if (
      typeof output !== 'object'
      || output === null
      || !('status' in output)
      || output.status !== 'ready'
      || !('provider' in output)
      || typeof output.provider !== 'string'
      || !getImageGenerationProviders().includes(
        output.provider as ImageGenerationProvider,
      )
      || !('model' in output)
      || typeof output.model !== 'string'
      || !isKnownImageGenerationModel(output.model, output.provider)
    ) {
      continue
    }

    return getImageGenerationCost(
      output.model,
      getToolInputAspectRatio(part.input),
    )
  }

  return undefined
}

function getToolInputAspectRatio(input: unknown): string {
  const defaultAspectRatio = '1:1'

  if (
    typeof input !== 'object'
    || input === null
    || !('aspectRatio' in input)
    || typeof input.aspectRatio !== 'string'
  ) {
    return defaultAspectRatio
  }

  return input.aspectRatio
}

/**
 * The level a replayed assistant message is judged by. A direct-provider
 * message persisted while the model was curated always-on stores `off`, so it
 * is resolved against the model's current capability (a model that cannot
 * stop reasoning maps `off` to its default level) and keeps its reasoning
 * text. Gateway replays keep the persisted level untouched.
 */
function getReplayReasoningLevel(
  persistedLevel: ReasoningLevel,
  gatewayId: GatewayId | undefined,
  model: Model | undefined,
): ReasoningLevel {
  if (gatewayId || !model) {
    return persistedLevel
  }

  return resolveReasoningLevelForModel(model, persistedLevel)
}

async function updateResumedAssistantMessage(input: {
  db: ReturnType<typeof useDb>
  chatId: string
  publicId: string
  parts: UIMessage['parts']
  tools: ModelTool[]
  usage: MessageUsage | null
}): Promise<{ id: string, publicId: string | null } | undefined> {
  const [row] = await input.db.update(schema.messages)
    .set({
      parts: input.parts,
      tools: input.tools,
      usage: input.usage,
    })
    .where(and(
      eq(schema.messages.publicId, input.publicId),
      eq(schema.messages.chatId, input.chatId),
      eq(schema.messages.role, 'assistant'),
    ))
    .returning({
      id: schema.messages.id,
      publicId: schema.messages.publicId,
    })

  return row
}

/**
 * Stores a reply that holds a Google result together with the chat flag
 * (`chats.google_data_at`) and the cleared share opt-in, in one D1 batch:
 * the flag can never miss a stored Google result, and a failed batch fails
 * the persist instead of leaving an unflagged chat.
 */
async function persistAssistantWithGoogleFlag(input: {
  db: ReturnType<typeof useDb>
  chatId: string
  publicId: string
  resume: boolean
  values: Partial<typeof schema.messages.$inferInsert>
}): Promise<{ id: string, publicId: string | null } | undefined> {
  const returning = {
    id: schema.messages.id,
    publicId: schema.messages.publicId,
  }
  const messageStatement = input.resume
    ? input.db.update(schema.messages)
      .set(input.values)
      .where(and(
        eq(schema.messages.publicId, input.publicId),
        eq(schema.messages.chatId, input.chatId),
        eq(schema.messages.role, 'assistant'),
      ))
      .returning(returning)
    : input.db.insert(schema.messages)
      .values({
        ...input.values,
        publicId: input.publicId,
      } as typeof schema.messages.$inferInsert)
      .returning(returning)
  const [rows] = await input.db.batch([
    messageStatement,
    ...buildGoogleContentPersistStatements(input.db, input.chatId),
  ])

  return rows[0]
}

type MultiConsumerStreamTextResult = Extract<
  ReturnType<typeof streamText>,
  { steps: unknown }
>

/**
 * `pausedParts` are the reply's parts before the D1 redaction, returned
 * only when the stored reply waits for approval or for its next round
 * (`continuesInRound`), so the caller can keep the result bodies D1 does
 * not hold.
 */
interface PersistAssistantMessageResult {
  persisted: boolean
  emptyAnswerFailure: boolean
  answered: boolean
  stopped?: boolean
  /** The known cost of the whole reply, also of its earlier rounds. */
  costUsd?: number | null
  continuesInRound?: boolean
  pausedParts?: UIMessage['parts']
}

type LoopOptions = Partial<Pick<
  Parameters<typeof streamText>[0],
  'stopWhen' | 'prepareStep' | 'timeout'
>>

/** The tool loop with more reasons to end between two steps. */
function withLoopStops(
  options: LoopOptions | undefined,
  stops: StopCondition<ToolSet>[],
): LoopOptions {
  if (!options || stops.length === 0) {
    return options ?? {}
  }

  return {
    ...options,
    stopWhen: options.stopWhen
      ? [...[options.stopWhen].flat(), ...stops] as StopCondition<ToolSet>[]
      : stops,
  }
}

/**
 * The next round starts only from a reply that ends with the mark. A reply
 * that waits for approval gets none: the answer starts the next step.
 */
function withCutReplyMark(
  parts: UIMessage['parts'],
  mark: UIMessage['parts'][number],
): UIMessage['parts'] {
  return hasAwaitingApprovalToolPart(parts) ? parts : [...parts, mark]
}

/**
 * What a reply that was cut in the middle of a step is stored with, so that
 * a later round goes on from it (`createChatHandover`). A round that the user
 * stops in the open page is never stored. One that works without its page is
 * (`storesAfterStop`), whether it was cut or came to its own end after the
 * Stop: the user sees what it did and can continue.
 */
interface CutReplyInput {
  isCut: () => boolean
  storesAfterStop: () => boolean
  budgetPart: UIMessage['parts'][number]
  /** The usage of the steps that ended before the cut. */
  getUsage: () => MessageUsage | undefined
}

async function persistAssistantMessageFromStream(input: {
  stream: ReadableStream<any>
  result: MultiConsumerStreamTextResult
  db: ReturnType<typeof useDb>
  event: RequestEvent
  providerId: string
  supportedProviderId: SupportedProviderId | GatewayId | undefined
  keyOwner: KeyOwnerType
  userId: number
  organizationId: SpaceId
  chatId: string
  projectId: string | null
  modelId: string
  reasoning: 'off' | 'low' | 'medium' | 'high'
  tools: string[]
  publicId: string
  searchRates: SearchRates
  externalSearchProvider: ExternalSearchProviderId | undefined
  exaSearchLevel: ExaSearchLevel
  logger: {
    set: (fields: Record<string, unknown>) => void
  }
  vercelGatewayClient?: GatewayProvider
  scheduleBackgroundWork?: (promise: Promise<unknown>) => void
  gatewayId?: GatewayId
  gatewayPricing?: GatewayModel['pricing']
  followUpToolNames: Set<string>
  knowledgeTokens?: number
  knowledgeMode?: KnowledgeDecisionMode
  autoWebSearch?: AutoWebSearchOutcome
  autoWebSearchScore?: number
  autoWebSearchProvider?: MessageUsage['autoWebSearchProvider']
  getCacheWritesOffStepIndex?: () => number | undefined
  getSearchAnswerContinuation?: () => SearchAnswerContinuationResult | undefined
  approvedToolResults?: readonly ApprovedToolResult[]
  getCodeExecutionFileIds?: () => string[]
  getRunState?: () => Promise<GenerationRunState>
  cutReply?: CutReplyInput
  userMessagePublicId?: string
  pastChatChipPart?: UIMessage['parts'][number]
  skillActivationParts?: UIMessage['parts']
  googleToolsWithheldPart?: UIMessage['parts'][number]
  omittedContextFilesPart?: UIMessage['parts'][number]
  knowledgeNoticePart?: UIMessage['parts'][number]
  googleToolOutcomeOf?: (toolCallId: string) => GoogleToolCallRecord | undefined
  getConnectorSecrets?: () => string[]
  isGoogleDerived?: () => boolean
  ensureGoogleDataFlag?: () => Promise<void>
  resume?: {
    storedMessage: UIMessage
    storedPartCount: number
    previousUsage: MessageUsage | null
  }
}): Promise<PersistAssistantMessageResult> {
  try {
    let isAborted = false
    let streamErrorText: string | undefined
    let responseMessage: UIMessage | null = null
    const trackedStream = input.stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        if (chunk?.type === 'abort') {
          isAborted = true
        }

        if (chunk?.type === 'error' && typeof chunk.errorText === 'string') {
          streamErrorText = chunk.errorText
        }

        controller.enqueue(chunk)
      },
    }))

    for await (const message of readUIMessageStream<UIMessage>({
      stream: trackedStream,
      ...(input.resume ? { message: input.resume.storedMessage } : {}),
      onError(error) {
        input.logger.set({
          attributes: {
            assistantStreamParse: {
              error: exceptionMessage(error),
            },
          },
        })
      },
    })) {
      responseMessage = message
    }

    const runState = await input.getRunState?.() ?? 'current'
    const cutReply = isAborted
      && input.cutReply?.isCut()
      && (runState === 'current' || input.cutReply.storesAfterStop())
      ? input.cutReply
      : undefined
    const storesEndedRound = runState === 'stopped'
      && !isAborted
      && input.cutReply?.storesAfterStop() === true
    const storesStoppedReply = runState === 'stopped'
      && !cutReply
      && !input.resume
      && input.userMessagePublicId !== undefined

    if (
      !responseMessage
      || runState === 'taken-over'
      || (isAborted && !storesStoppedReply && !cutReply)
      || (
        runState === 'stopped'
        && !storesStoppedReply
        && !storesEndedRound
        && !cutReply
      )
    ) {
      input.logger.set({
        attributes: {
          assistantPersist: {
            skipped: true,
            isAborted,
            runState,
            hasResponseMessage: responseMessage !== null,
            streamErrorText,
          },
        },
      })

      return { persisted: false, emptyAnswerFailure: false, answered: false }
    }

    if (
      input.isGoogleDerived?.()
      && holdsStickyGoogleFlagTrigger(responseMessage.parts)
    ) {
      await input.ensureGoogleDataFlag?.()
    }

    const streamedParts = cutReply
      ? withCutReplyMark(
        settleInterruptedParts(
          responseMessage.parts,
          input.resume?.storedPartCount ?? 0,
        ),
        cutReply.budgetPart,
      )
      : responseMessage.parts as UIMessage['parts']
    const responseParts = finalizeCodeExecutionParts(
      rewriteDocumentToolParts(rewriteArtifactToolParts(streamedParts)),
    )
    const gatewayImageResult = input.gatewayId
      ? await persistGatewayGeneratedImageParts({
        parts: responseParts,
        userId: input.userId,
        organizationId: input.organizationId,
        chatId: input.chatId,
        gatewayId: input.providerId,
        modelId: input.modelId,
        googleDerived: input.isGoogleDerived?.() === true,
        logger: input.logger,
      })
      : undefined
    const partsAfterGatewayImages = gatewayImageResult?.parts ?? responseParts
    const normalizationInput = {
      parts: partsAfterGatewayImages,
      providerId: input.providerId,
      chatId: input.chatId,
      userId: input.userId,
      organizationId: input.organizationId,
      logger: input.logger,
      requestedTools: input.tools,
      streamErrorText,
    }
    const normalizedParts = await normalizeAssistantParts(
      normalizationInput,
    )
    const isAwaitingApproval = hasAwaitingApprovalToolPart(normalizedParts)
    const ranFollowUpToolWithoutAnswer = !storesStoppedReply
      && input.followUpToolNames.size > 0
      && !isAwaitingApproval
      && !readEndingToolBudget(normalizedParts)
      && !hasVisibleTextAfterLastFollowUpTool({
        parts: normalizedParts,
        followUpToolNames: input.followUpToolNames,
      })
      && responseParts.some((part) => {
        return isToolUIPart(part)
          && isFollowUpToolPart(part, input.followUpToolNames)
          && (
            part.state === 'output-available'
            || part.state === 'output-error'
          )
      })
    const partsBeforeSizeGuard: UIMessage['parts'] = ranFollowUpToolWithoutAnswer
      ? [...normalizedParts, {
        type: 'text',
        text: getPersistedEmptyAnswerFailureText(),
      }]
      : normalizedParts
    const persistedParts = stripUndeliveredInlineDataParts(
      redactGoogleToolPartsForPersistence(
        redactConnectorToolPartsForPersistence(
          redactSkillToolPartsForPersistence(
            redactMemoryToolPartsForPersistence(
              redactSearchToolPartsForPersistence(
                appendSkillActivationParts([
                  ...(input.googleToolsWithheldPart
                    ? [input.googleToolsWithheldPart]
                    : []),
                  ...(input.omittedContextFilesPart
                    ? [input.omittedContextFilesPart]
                    : []),
                  ...(input.knowledgeNoticePart
                    ? [input.knowledgeNoticePart]
                    : []),
                  ...(input.skillActivationParts ?? []),
                  ...partsBeforeSizeGuard,
                ]),
              ),
            ),
          ),
          input.getConnectorSecrets?.() ?? [],
        ),
        input.googleToolOutcomeOf,
      ),
      input.logger,
    )
    const finalParts = storesStoppedReply
      ? finalizeStoppedReplyParts(persistedParts)
      : persistedParts

    if (!hasMeaningfulAssistantParts(finalParts) && !cutReply) {
      return { persisted: false, emptyAnswerFailure: false, answered: false }
    }

    if (input.resume && finalParts.length < input.resume.storedPartCount) {
      input.logger.set({
        attributes: {
          assistantPersist: {
            skipped: true,
            resumedPartsShrank: true,
            storedParts: input.resume.storedPartCount,
            finalParts: finalParts.length,
          },
        },
      })

      return { persisted: false, emptyAnswerFailure: false, answered: false }
    }

    const generatedFileIds = [
      ...getGeneratedImageFileIds(
        partsAfterGatewayImages,
        input.providerId,
        normalizedParts,
      ),
      ...(gatewayImageResult?.fileIds ?? []),
      ...(input.getCodeExecutionFileIds?.() ?? []),
    ]
    const usedImageGeneration = responseParts.some((part) => {
      return part.type === 'tool-generate_image'
        && (
          part.state === 'output-available'
          || part.state === 'output-error'
        )
    }) || (gatewayImageResult?.fileIds.length ?? 0) > 0

    let usage: MessageUsage | undefined
    let vercelGenerationId: string | undefined

    try {
      const steps = withoutOmittedStepCacheWrites(
        await input.result.steps,
        input.getCacheWritesOffStepIndex?.(),
        input.modelId,
      )
      const continuation = input.getSearchAnswerContinuation?.()
      const usageSteps: SearchAnswerContinuationStep[] = continuation
        ? [...steps, ...continuation.steps]
        : steps
      const resolvedUsage = resolveLoopUsage(
        await input.result.usage,
        usageSteps,
      )

      if (input.gatewayId === 'vercel') {
        vercelGenerationId = readVercelGenerationId(
          steps.at(-1)?.providerMetadata,
        )
      }

      const gatewayCost = resolveLiveGatewayCost({
        gatewayId: input.gatewayId,
        steps: usageSteps,
        pricing: input.gatewayPricing,
        usage: resolvedUsage,
      })
      const baseUsage = buildMessageUsage(
        resolvedUsage,
        input.modelId,
        input.providerId,
        gatewayCost?.totalCost,
        usageSteps.map(step => step.usage),
      )
      const imageGenerationCost = getGeneratedImageCostFromParts(
        responseParts,
      )
      const search = resolveUnbundledSearchUsage({
        gatewayId: input.gatewayId,
        providerId: input.providerId,
        modelId: input.modelId,
        steps: usageSteps,
        approvedToolResults: input.approvedToolResults,
        rates: input.searchRates,
        externalSearchProvider: input.externalSearchProvider,
        exaSearchLevel: input.exaSearchLevel,
      })
      const usageWithCosts = addSearchUsage(
        addImageGenerationCostToUsage(baseUsage, imageGenerationCost),
        search,
      )

      const usageWithEstimate = usageWithCosts && gatewayCost?.costEstimated
        ? { ...usageWithCosts, costEstimated: true }
        : usageWithCosts

      const usageWithKnowledge = input.knowledgeTokens === undefined
        ? usageWithEstimate
        : addKnowledgeContextUsage(usageWithEstimate, {
          steps: usageSteps,
          knowledgeTokens: input.knowledgeTokens,
          knowledgeMode: input.knowledgeMode,
        })

      usage = addAutoWebSearchUsage(
        usageWithKnowledge,
        input.autoWebSearch,
        {
          score: input.autoWebSearchScore,
          searchProvider: input.autoWebSearchProvider,
        },
      )
    } catch (exception) {
      input.logger.set({
        attributes: {
          usageCapture: {
            error: exceptionMessage(exception),
          },
        },
      })
    }

    usage ??= cutReply?.getUsage()

    if (input.autoWebSearch) {
      input.logger.set({
        attributes: {
          autoWebSearchResult: buildAutoWebSearchResultLog({
            outcome: input.autoWebSearch,
            parts: responseParts,
            searchUnits: usage?.searchUnits,
            provider: usage?.provider ?? input.providerId,
            model: input.modelId,
            searchProvider: input.externalSearchProvider ?? 'native',
          }),
        },
      })
    }

    const turn = input.resume || !input.userMessagePublicId
      ? { isAnswered: false, stoppedReplies: [] }
      : await readTurnBeforeReply({
        db: input.db,
        chatId: input.chatId,
        userMessagePublicId: input.userMessagePublicId,
        storesStoppedReply,
        logger: input.logger,
      })

    if (turn.isAnswered) {
      return { persisted: false, emptyAnswerFailure: false, answered: false }
    }

    const assistantTools: ModelTool[] = usedImageGeneration
      ? ['image_generation']
      : []
    const assistantMessage = hasGoogleToolResult(responseParts)
      ? await persistAssistantWithGoogleFlag({
        db: input.db,
        chatId: input.chatId,
        publicId: input.publicId,
        resume: !!input.resume,
        values: input.resume
          ? {
            parts: finalParts,
            tools: assistantTools,
            usage: sumMessageUsages(input.resume.previousUsage, usage) ?? null,
          }
          : {
            chatId: input.chatId,
            role: 'assistant',
            parts: input.pastChatChipPart
              ? [input.pastChatChipPart, ...finalParts]
              : finalParts,
            tools: assistantTools,
            reasoning: input.reasoning,
            usage: usage ?? null,
          },
      })
      : input.resume
        ? await updateResumedAssistantMessage({
          db: input.db,
          chatId: input.chatId,
          publicId: input.publicId,
          parts: finalParts,
          tools: assistantTools,
          usage: sumMessageUsages(input.resume.previousUsage, usage) ?? null,
        })
        : await insertMessageWithPublicId({
          db: input.db,
          values: {
            chatId: input.chatId,
            role: 'assistant',
            parts: input.pastChatChipPart
              ? [input.pastChatChipPart, ...finalParts]
              : finalParts,
            tools: assistantTools,
            reasoning: input.reasoning,
            usage: usage ?? null,
          },
          publicId: input.publicId,
        })

    if (assistantMessage && turn.stoppedReplies.length > 0) {
      const replacedStoppedReplies = await deleteStoppedReplies({
        db: input.db,
        userId: input.userId,
        chatId: input.chatId,
        replies: turn.stoppedReplies,
        logger: input.logger,
      })

      input.logger.set({
        attributes: { assistantPersist: { replacedStoppedReplies } },
      })
    }

    if (
      assistantMessage
      && input.vercelGatewayClient
      && input.scheduleBackgroundWork
      && vercelGenerationId
    ) {
      input.scheduleBackgroundWork(persistVercelGenerationCost({
        db: input.db,
        client: input.vercelGatewayClient,
        generationId: vercelGenerationId,
        publicId: input.publicId,
        logger: input.logger,
      }))
    }

    if (assistantMessage) {
      await indexMessagesForSearch({
        db: input.db,
        userId: input.userId,
        messages: [{
          id: assistantMessage.id,
          parts: finalParts,
        }],
        logger: input.logger,
        stage: 'assistant-message',
      })
    } else {
      input.logger.set({
        attributes: {
          assistantPersist: {
            insertReturnedNull: true,
            publicId: input.publicId,
          },
        },
      })
    }

    const documentIds = collectMessageDocumentIds(finalParts)

    if (assistantMessage && documentIds.length > 0) {
      await linkDocumentsToMessage(input.db, {
        userId: input.userId,
        messageRowId: decodePublicId(assistantMessage.id),
        documentIds,
        logger: input.logger,
      })
    }

    const connectorImageFileIds = collectConnectorImageFileIds(finalParts)

    if (assistantMessage && connectorImageFileIds.length > 0) {
      await linkConnectorImagesToMessage(input.db, {
        userId: input.userId,
        messagePublicId: input.publicId,
        fileIds: connectorImageFileIds,
      }, input.logger)
    }

    if (assistantMessage && generatedFileIds.length > 0) {
      let filesLinked = false

      try {
        await input.db
          .update(schema.files)
          .set({
            originMessageId: sql`(
              select ${schema.messages.id}
              from ${schema.messages}
              where ${schema.messages.publicId} = ${input.publicId}
            )`,
          })
          .where(and(
            eq(schema.files.userId, input.userId),
            isInReachableSpace(schema.files),
            eq(schema.files.source, 'assistant'),
            eq(schema.files.originProvider, input.providerId),
            inArray(schema.files.id, generatedFileIds),
          ))

        filesLinked = true
      } catch {
        input.logger.set({
          assistantFiles: {
            action: 'origin-link-failed',
            count: generatedFileIds.length,
            chatId: input.chatId,
            userId: input.userId,
            errorCode: 'assistant-file-link-failed',
          },
        })
      }

      if (filesLinked) {
        try {
          const activeShare = await getActiveShareForChat(
            input.chatId,
            input.event,
          )

          if (activeShare?.showFiles) {
            await syncChatShareFiles(
              activeShare.id,
              input.chatId,
              input.userId,
              true,
              input.event,
            )
          }
        } catch {
          input.logger.set({
            assistantFiles: {
              action: 'share-sync-failed',
              count: generatedFileIds.length,
              chatId: input.chatId,
              userId: input.userId,
              errorCode: 'assistant-file-share-sync-failed',
            },
          })
        }
      }
    }

    const continuesInRound = !!assistantMessage
      && !isAwaitingApproval
      && canContinueToolRound(finalParts)

    return {
      persisted: true,
      costUsd: getUsageCostUsd(input.resume
        ? sumMessageUsages(input.resume.previousUsage, usage)
        : usage),
      stopped: storesStoppedReply,
      continuesInRound,
      emptyAnswerFailure: ranFollowUpToolWithoutAnswer,
      answered: !!assistantMessage
        && !streamErrorText
        && !isAwaitingApproval
        && !hasPersistedFailureNotice(finalParts),
      ...(continuesInRound || (assistantMessage && isAwaitingApproval)
        ? { pausedParts: partsBeforeSizeGuard }
        : {}),
    }
  } catch (exception) {
    const chatError = normalizeChatError({
      error: exception,
      event: input.event,
      providerId: input.supportedProviderId,
      keyOwner: input.keyOwner,
      code: 'message-persist-failed',
      message: 'The response could not be saved.',
    })

    input.logger.set({
      message: chatError.message,
      stage: 'persist-assistant-message',
      errorCode: chatError.code,
      providerStatus: chatError.status,
      providerRequestId: chatError.providerRequestId,
      errorMessage: chatError.why,
      attributes: {
        assistantPersist: {
          error: exceptionMessage(exception),
        },
      },
    })
    emitChatErrorLog({
      chatError,
      event: input.event,
      stage: 'persist-assistant-message',
      userId: input.userId,
      chatId: input.chatId,
      projectId: input.projectId,
      modelId: input.modelId,
      reasoning: input.reasoning,
      tools: input.tools,
    })

    throw chatError
  }
}

function hasPersistedFailureNotice(parts: UIMessage['parts']): boolean {
  return parts.some((part) => {
    return part.type === 'text'
      && (
        isPersistedEmptyAnswerFailureText(part.text)
        || isPersistedOversizedResponseFailureText(part.text)
        || isPersistedImageGenerationFailureText(part.text)
      )
  })
}

/**
 * A persisted image-generation or empty-answer failure notice makes
 * `hasMeaningfulAssistantParts` return true (it is a non-empty text part),
 * but it is not a real answer the user asked to replay by clicking
 * Regenerate — these are the same predicates `sanitizeMessageParts` uses to
 * keep this text out of model context.
 *
 * The empty-answer marker is checked unconditionally, ahead of the
 * tool/source-url parts it is persisted alongside: those parts alone
 * already satisfy `hasMeaningfulAssistantParts` (a `source-url` part
 * always does), so filtering only the text and rechecking would still
 * report this reply as meaningful and trap Regenerate into replaying the
 * same "didn't answer" notice forever, exactly like the image-generation
 * case this mirrors.
 */
function isFailureOnlyAssistantReply(parts: UIMessage['parts']): boolean {
  const hasWholeMessageFailure = parts.some((part) => {
    return part.type === 'text'
      && (
        isPersistedEmptyAnswerFailureText(part.text)
        || isPersistedOversizedResponseFailureText(part.text)
      )
  })

  if (hasWholeMessageFailure) {
    return true
  }

  const partsWithoutFailureText = parts.filter((part) => {
    return part.type !== 'text'
      || !isPersistedImageGenerationFailureText(part.text)
  })

  return !hasMeaningfulAssistantParts(partsWithoutFailureText)
}

/**
 * A stored reply that answers its user message: something meaningful that
 * is neither a failure notice alone nor a reply the user stopped (both are
 * replaced by the next send of that message).
 */
function isAnsweredAssistantReply(parts: UIMessage['parts']): boolean {
  return hasMeaningfulAssistantParts(parts)
    && !isFailureOnlyAssistantReply(parts)
    && !hasReplyStoppedPart(parts)
}

/**
 * Right before a send stores its reply, reads in D1 what its user message
 * already has: a stopped reply is not stored once anything follows the user
 * message, any other reply is not stored once an answered reply exists (a
 * run that KV still showed as current). Otherwise it returns the turn's
 * stopped replies, which the caller deletes only after its own reply is
 * stored, so a failed insert never leaves the message with no reply. A D1
 * failure is logged and lets the reply be stored.
 */
async function readTurnBeforeReply(input: {
  db: ReturnType<typeof useDb>
  chatId: string
  userMessagePublicId: string
  storesStoppedReply: boolean
  logger: { set: (fields: Record<string, unknown>) => void }
}): Promise<{
  isAnswered: boolean
  stoppedReplies: MessageAfterUserMessage[]
}> {
  try {
    const laterMessages = await loadMessagesAfterUserMessage(input)

    if (input.storesStoppedReply) {
      if (laterMessages.length > 0) {
        input.logger.set({
          attributes: {
            assistantPersist: { skipped: true, stoppedReplySuperseded: true },
          },
        })
      }

      return { isAnswered: laterMessages.length > 0, stoppedReplies: [] }
    }

    const turnReplies = takeTurnReplies(laterMessages)
    const isAnswered = turnReplies.some((message) => {
      return message.role === 'assistant'
        && isAnsweredAssistantReply(message.parts as UIMessage['parts'])
    })

    if (isAnswered) {
      input.logger.set({
        attributes: {
          assistantPersist: { skipped: true, turnAlreadyAnswered: true },
        },
      })

      return { isAnswered: true, stoppedReplies: [] }
    }

    return {
      isAnswered: false,
      stoppedReplies: turnReplies.filter((message) => {
        return message.role === 'assistant'
          && isReplaceableReply(message.parts)
      }),
    }
  } catch (exception) {
    input.logger.set({
      attributes: {
        assistantPersist: { turnCheckError: exceptionMessage(exception) },
      },
    })

    return { isAnswered: false, stoppedReplies: [] }
  }
}

function findPersistedAssistantReply(
  messages: Array<{
    id: string
    role: string
    parts: UIMessage['parts']
    tools: ModelTool[]
    reasoning: 'off' | 'low' | 'medium' | 'high'
    usage: MessageUsage | null
    createdAt: string | number | Date | null
  }>,
  userMessageIndex: number,
) {
  if (userMessageIndex < 0) {
    return undefined
  }

  for (
    let messageIndex = userMessageIndex + 1;
    messageIndex < messages.length;
    messageIndex += 1
  ) {
    const message = messages[messageIndex]

    if (!message || message.role === 'user') {
      return undefined
    }

    if (
      message.role === 'assistant'
      && isAnsweredAssistantReply(message.parts)
    ) {
      return message
    }
  }

  return undefined
}

const supportedProviderIds: SupportedProviderId[] = [
  'openai',
  'google',
  'anthropic',
  'xai',
  'deepseek',
  'moonshotai',
  'qwen',
]

function toSupportedProviderId(
  providerId: string,
): SupportedProviderId | undefined {
  return supportedProviderIds.find((id) => {
    return id === providerId
  })
}

function emitChatErrorLog(input: {
  chatError: ChatErrorPayload
  event: RequestEvent
  stage: string
  userId: number
  chatId: string
  projectId: string | null
  modelId: string
  reasoning: string
  tools: string[]
}) {
  log.error({
    message: input.chatError.message,
    why: input.chatError.why,
    fix: input.chatError.fix,
    status: input.chatError.status,
    requestId: input.chatError.requestId,
    providerId: input.chatError.providerId,
    providerRequestId: input.chatError.providerRequestId,
    errorCode: input.chatError.code,
    stage: input.stage,
    userId: input.userId,
    chatId: input.chatId,
    projectId: input.projectId,
    modelId: input.modelId,
    reasoning: input.reasoning,
    tools: input.tools,
    method: 'POST',
    path: getRequestURL(input.event).pathname,
  })

  if (
    input.stage === 'tool'
    || input.stage === 'persist-assistant-message'
  ) {
    return
  }

  const waitUntilContext = (input.event.context as {
    cloudflare?: {
      context?: { waitUntil?: (promise: Promise<unknown>) => void }
    }
  } | undefined)?.cloudflare?.context
  const waitUntil = waitUntilContext?.waitUntil?.bind(waitUntilContext)

  if (!waitUntil) {
    return
  }

  waitUntil(trackFirstSendFailure({
    userId: input.userId,
    providerId: input.chatError.providerId ?? 'unknown',
    errorCode: input.chatError.code,
    path: getRequestURL(input.event).pathname,
    parentRequestId: input.chatError.requestId,
    waitUntil,
  }))
}
