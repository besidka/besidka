import type {
  Instructions,
  PrepareStepFunction,
  StopCondition,
  ToolSet,
} from 'ai'
import type { FormattedTools } from '~~/server/types/tools.d'
import { stepCountIs } from 'ai'
import { getGatewayModelProviderPrefix } from '#shared/utils/gateway-model-id'
import { isChatSearchToolName } from '~~/server/utils/ai/chat-search-tools'
import { isMemoryToolName } from '~~/server/utils/ai/memory-tools'
import { isProjectKnowledgeToolName } from '~~/server/utils/ai/knowledge-tools'
import { isSkillToolName } from '#shared/utils/skills/runtime'
import { isBesidkaChatToolName } from '#shared/utils/besidka-tool-permissions'
import type { ToolApprovalTaintKind } from '#shared/utils/tool-approval-policy'
import { isToolIndexLoadToolName } from '#shared/utils/tool-index'
import { isExternalSearchToolName } from '~~/server/utils/ai/external-search-cost'
import { resolveGoogleCacheWriteOptOut } from '~~/server/utils/ai/prompt-cache-control'
import { TOOL_ROUND_PROGRESS_INSTRUCTIONS } from '~~/server/utils/ai/tool-rounds'
import {
  isConnectorToolName,
  marksItsOwnRuns,
  untrustedTaintOfToolResult,
} from '~~/server/utils/tool-approval/untrusted-results'
import type { UntrustedContentGuard } from '~~/server/utils/tool-approval/untrusted-results'

export const TOOL_LOOP_MAX_TOOL_STEPS = 3
export const TOOL_LOOP_MAX_STEPS = TOOL_LOOP_MAX_TOOL_STEPS + 1
export const TOOL_LOOP_TOTAL_TIMEOUT_MS = 540_000
export const TOOL_LOOP_TOOL_TIMEOUT_MS = 60_000
export const TOOL_LOOP_CONTINUATION_TIMEOUT_MS = 180_000

const TOOL_LOOP_FINAL_STEP_INSTRUCTIONS = [
  'Your search budget is used up. Answer the user\'s question now using',
  'the search results already gathered above; do not call any more tools.',
].join(' ')

interface FollowUpTurnMarker {
  requiresFollowUpTurn: true
}

export interface ToolLoopOptions {
  stopWhen: StopCondition<ToolSet> | StopCondition<ToolSet>[]
  timeout: {
    totalMs: number
    toolMs: number
  }
  prepareStep: PrepareStepFunction<ToolSet>
}

export interface ToolLoopBudget {
  chatSearchSteps?: number
  externalSearchSteps?: number
  knowledgeSteps?: number
  skillSteps?: number
  connectorSteps?: number
  besidkaSteps?: number
  toolIndexSteps?: number
  guard?: UntrustedContentGuard
  finalStepInstructions?: () => string | undefined
}

export interface ResolvedToolLoop {
  options: ToolLoopOptions
  maxSteps: number
  /**
   * The index of the step that was sent with cache writes switched off, once
   * it was sent. The cost code counts no write for it.
   */
  getCacheWritesOffStepIndex: () => number | undefined
}

/**
 * Opts one tool into the multi-step loop: after this tool produces a result,
 * the model gets another turn so it can answer in natural language using that
 * result. Only mark a tool whose result is *input to an answer*, never a tool
 * whose result IS the answer — `generate_image`'s tool result is the rendered
 * deliverable and a follow-up turn there would make the model narrate an
 * image the user can already see, at the price of a second billed generation.
 *
 * Never combine this marker with a forced `toolChoice: { type: 'tool' }`: a
 * forced choice re-selects the same tool on every step, defeating the
 * follow-up turn's purpose of letting the model choose to answer instead.
 * `resolveToolLoopOptions()`'s final step removes the tools for most
 * providers, but Anthropic gets an instructions-only nudge instead (see
 * `createToolLoopPrepareStep()`), so a forced choice there would still win
 * and the loop would exhaust its budget without ever answering.
 */
export function withFollowUpTurn<Tool extends object>(
  tool: Tool,
): Tool & FollowUpTurnMarker {
  return {
    ...tool,
    requiresFollowUpTurn: true,
  }
}

export function toolRequiresFollowUpTurn(tool: unknown): boolean {
  if (typeof tool !== 'object' || tool === null) {
    return false
  }

  return (tool as Record<string, unknown>).requiresFollowUpTurn === true
}

function isBudgetedLookupToolName(toolName: string): boolean {
  return isChatSearchToolName(toolName) || isMemoryToolName(toolName)
}

function isWebFollowUpToolName(toolName: string): boolean {
  return !isBudgetedLookupToolName(toolName)
    && !isProjectKnowledgeToolName(toolName)
    && !isSkillToolName(toolName)
    && !isConnectorToolName(toolName)
    && !isBesidkaChatToolName(toolName)
    && !isToolIndexLoadToolName(toolName)
}

/**
 * The kind of untrusted content one finished tool part brought. An error of a
 * tool whose runtime marks its own calls (connectors, Besidka and Google
 * tools) does not count here: the runtime already marked it if the call ran,
 * and a call refused before it ran brought nothing in.
 */
function untrustedKindOfPart(part: unknown): ToolApprovalTaintKind | null {
  if (typeof part !== 'object' || part === null) {
    return null
  }

  const { type, toolName } = part as { type?: unknown, toolName?: unknown }

  if (
    typeof toolName !== 'string'
    || (type !== 'tool-result' && type !== 'tool-error')
    || (type === 'tool-error' && marksItsOwnRuns(toolName))
  ) {
    return null
  }

  return untrustedTaintOfToolResult(toolName)
}

function untrustedKindsOfSteps(
  steps: readonly unknown[],
): Set<ToolApprovalTaintKind> {
  const kinds = new Set<ToolApprovalTaintKind>()

  for (const step of steps) {
    if (typeof step !== 'object' || step === null) {
      continue
    }

    const { content, toolResults } = step as {
      content?: unknown
      toolResults?: unknown
    }

    for (const parts of [content, toolResults]) {
      for (const part of Array.isArray(parts) ? parts : []) {
        const kind = untrustedKindOfPart(part)

        if (kind) {
          kinds.add(kind)
        }
      }
    }
  }

  return kinds
}

function buildToolLoopFinalStepInstructions(
  instructions: Instructions | undefined,
  finalStepInstructions: string = TOOL_LOOP_FINAL_STEP_INSTRUCTIONS,
): string {
  if (typeof instructions !== 'string' || !instructions) {
    return finalStepInstructions
  }

  return `${instructions}\n\n${finalStepInstructions}`
}

const THINKING_TOOL_CHOICE_LIMITED_VENDORS = new Set([
  'qwen',
  'alibaba',
  'moonshotai',
  'deepseek',
  'deepseek-ai',
])

function isThinkingToolChoiceLimitedModel(
  model: Parameters<PrepareStepFunction<ToolSet>>[0]['model'],
): boolean {
  const gatewayVendor = (modelId: string) => {
    return getGatewayModelProviderPrefix(modelId)
      .replace(/^~/, '')
      .toLowerCase()
  }

  if (typeof model === 'string') {
    return THINKING_TOOL_CHOICE_LIMITED_VENDORS.has(gatewayVendor(model))
  }

  const providerVendor = model.provider.split('.')[0]?.toLowerCase() ?? ''

  return THINKING_TOOL_CHOICE_LIMITED_VENDORS.has(providerVendor)
    || THINKING_TOOL_CHOICE_LIMITED_VENDORS.has(gatewayVendor(model.modelId))
}

function isAnthropicGatewayModelId(modelId: string): boolean {
  return getGatewayModelProviderPrefix(modelId).replace(/^~/, '')
    === 'anthropic'
}

/**
 * Forces the loop's last allowed step (`maxSteps - 1`) to answer instead of
 * calling another tool. `stepCountIs(maxSteps)` stops the loop the instant a
 * step completes, with no regard for whether that step was itself a tool
 * call — without this, the model can spend its entire step budget on tool
 * calls and the send persists zero text.
 *
 * `toolChoice: 'none'` alone is not enough: `@ai-sdk/google` still sends the
 * function declarations with `functionCallingConfig.mode: 'NONE'`, and Gemini
 * has been observed ignoring it and calling a tool anyway. `activeTools: []`
 * removes the declarations from the request entirely (the core's
 * `prepareTools()` returns `undefined` for an empty tool set), so the model
 * has nothing left to call.
 *
 * Anthropic is the exception: its API rejects `tool_use`/`tool_result`
 * history sent without tool declarations, so a direct Anthropic model keeps
 * its tools and only gets the instructions addendum, and an Anthropic model
 * routed through a gateway keeps the declarations with `toolChoice: 'none'`.
 * Either can still call a tool on this step; the search-answer continuation
 * in the chat route is what guarantees the turn still ends with an answer.
 *
 * The changed instructions and the missing tools make this prompt a prefix of
 * no later one, so a cache entry written here is never read: a Gemini model
 * that bills its cache writes gets them switched off for this step (BES-689),
 * and `onCacheWritesOff` tells the caller. The exception is a round that may
 * continue: the forced step of the next round repeats this whole prompt and
 * reads the entry, so the writes stay on for the progress note.
 *
 * On every step it also inspects the previous steps' tool results, including
 * provider-executed ones such as native web search, and marks each kind of
 * untrusted content they brought (`untrustedTaintOfToolResult`) on the
 * guard. A mark is never taken back and the declared tools are left
 * untouched, so the memory write tools can refuse the rest of the request
 * without churning the provider's prompt cache.
 *
 * `finalStepInstructions`, read when the last step starts, replaces the
 * default "answer now" text: a send that ran connector or Besidka tools and
 * may continue in another round asks for a short progress note instead
 * (`server/utils/ai/tool-rounds.ts`); undefined keeps the default.
 */
function createToolLoopPrepareStep(
  maxSteps: number,
  guard: UntrustedContentGuard | undefined,
  finalStepInstructions: (() => string | undefined) | undefined,
  onCacheWritesOff: () => void,
): PrepareStepFunction<ToolSet> {
  return ({ steps, stepNumber, model, instructions }) => {
    if (guard && Array.isArray(steps)) {
      for (const kind of untrustedKindsOfSteps(steps)) {
        guard.markUntrusted(kind)
      }
    }

    if (stepNumber !== maxSteps - 1) {
      return undefined
    }

    const finalStepText = finalStepInstructions?.()
    const finalInstructions = buildToolLoopFinalStepInstructions(
      instructions,
      finalStepText,
    )

    if (typeof model === 'string') {
      return { toolChoice: 'none' as const, instructions: finalInstructions }
    }

    if (model.provider.startsWith('anthropic')) {
      return { instructions: finalInstructions }
    }

    if (isAnthropicGatewayModelId(model.modelId)) {
      return { toolChoice: 'none' as const, instructions: finalInstructions }
    }

    const providerOptions = finalStepText === TOOL_ROUND_PROGRESS_INSTRUCTIONS
      ? undefined
      : resolveGoogleCacheWriteOptOut(model.modelId)

    if (providerOptions) {
      onCacheWritesOff()
    }

    return {
      toolChoice: 'none' as const,
      activeTools: [],
      instructions: finalInstructions,
      ...(providerOptions ? { providerOptions } : {}),
    }
  }
}

/**
 * The multi-step trigger, deliberately structural and opt-in: a send only
 * gets `stopWhen`/`timeout`/`prepareStep` when one of its own tools carries
 * the `withFollowUpTurn()` marker. Returning `undefined` is what keeps every
 * other send on `streamText()`'s implicit `stopWhen: isStepCount(1)` default,
 * so the call arguments for those sends stay exactly as they were before the
 * loop existed — see the single-step characterization suite.
 *
 * Having an `execute()` is explicitly NOT the trigger. Image generation is a
 * client-executed tool with a real `execute()` that must stay single-step,
 * and the AI SDK would happily continue past it (its continuation condition
 * only counts client tool calls that produced results) if a blanket
 * `stopWhen` were set.
 *
 * The step cap is the tool steps plus one guaranteed final step that forces
 * an answer — see `createToolLoopPrepareStep()` above for how.
 * `TOOL_LOOP_MAX_TOOL_STEPS` search rounds are granted when at least one
 * registered follow-up tool is neither a chat-search, a memory nor a
 * project-knowledge tool (web search). When that web tool is Brave or Exa
 * (`web_search_brave`, `web_search_exa`) and `externalSearchSteps` is set,
 * the web family gets `externalSearchSteps` rounds instead, so the model can
 * search, think and search again; every other web follow-up tool keeps
 * `TOOL_LOOP_MAX_TOOL_STEPS`. `chatSearchSteps` more when a
 * chat-search or memory tool is registered, `knowledgeSteps` more when a
 * project-knowledge tool is registered, `skillSteps` more when a skill
 * tool is registered, and `connectorSteps` more when a connector tool
 * (`mcp__<slug>__<tool>`) is registered, and `besidkaSteps` more when a
 * Besidka tool (`besidka__<name>`) is registered, and `toolIndexSteps` more
 * when the tool index load tool is registered, so no lookup family ever
 * eats another family's rounds.
 * When the follow-up tools grant no steps at all (lookup tools with a
 * non-positive allowance), the cap falls back to
 * `TOOL_LOOP_MAX_TOOL_STEPS` so the loop never degenerates to a single step.
 * Each step is a full provider round-trip, and the KV generation-in-progress
 * guard this route sets is a short heartbeat-renewed lease (see
 * `generation-guard.ts`), so it stays alive for as long as the loop runs
 * without being sized from these timeouts.
 *
 * Returns the cap next to the options because `ToolLoopOptions` is spread
 * straight into `streamText()` and must not carry extra keys; the chat route
 * reads `maxSteps` to derive the forced-answer step index.
 */
export function resolveToolLoop(
  tools: FormattedTools['tools'],
  budget?: ToolLoopBudget,
): ResolvedToolLoop | undefined {
  if (!tools) {
    return undefined
  }

  const followUpToolNames = Object.entries(tools)
    .filter(([, candidate]) => toolRequiresFollowUpTurn(candidate))
    .map(([toolName]) => toolName)

  if (!followUpToolNames.length) {
    return undefined
  }

  const hasWebFollowUpTool = followUpToolNames.some(isWebFollowUpToolName)
  const hasExternalSearchTool = followUpToolNames.some(
    isExternalSearchToolName,
  )
  const hasChatSearchTool = followUpToolNames.some(isBudgetedLookupToolName)
  const hasKnowledgeTool = followUpToolNames.some(isProjectKnowledgeToolName)
  const hasSkillTool = followUpToolNames.some(isSkillToolName)
  const hasConnectorTool = followUpToolNames.some(isConnectorToolName)
  const hasBesidkaTool = followUpToolNames.some(isBesidkaChatToolName)
  const hasToolIndexTool = followUpToolNames.some(isToolIndexLoadToolName)
  const chatSearchSteps = Math.max(0, budget?.chatSearchSteps ?? 0)
  const externalSearchSteps = Math.max(0, budget?.externalSearchSteps ?? 0)
  const knowledgeSteps = Math.max(0, budget?.knowledgeSteps ?? 0)
  const skillSteps = Math.max(0, budget?.skillSteps ?? 0)
  const connectorSteps = Math.max(0, budget?.connectorSteps ?? 0)
  const besidkaSteps = Math.max(0, budget?.besidkaSteps ?? 0)
  const toolIndexSteps = Math.max(0, budget?.toolIndexSteps ?? 0)
  const webSteps = hasExternalSearchTool && externalSearchSteps > 0
    ? externalSearchSteps
    : TOOL_LOOP_MAX_TOOL_STEPS
  const toolSteps = (hasWebFollowUpTool ? webSteps : 0)
    + (hasChatSearchTool ? chatSearchSteps : 0)
    + (hasKnowledgeTool ? knowledgeSteps : 0)
    + (hasSkillTool ? skillSteps : 0)
    + (hasConnectorTool ? connectorSteps : 0)
    + (hasBesidkaTool ? besidkaSteps : 0)
    + (hasToolIndexTool ? toolIndexSteps : 0)
  const maxSteps = (toolSteps || TOOL_LOOP_MAX_TOOL_STEPS) + 1
  let cacheWritesOffStepIndex: number | undefined

  return {
    options: {
      stopWhen: stepCountIs(maxSteps),
      timeout: {
        totalMs: TOOL_LOOP_TOTAL_TIMEOUT_MS,
        toolMs: TOOL_LOOP_TOOL_TIMEOUT_MS,
      },
      prepareStep: createToolLoopPrepareStep(
        maxSteps,
        budget?.guard,
        budget?.finalStepInstructions,
        () => {
          cacheWritesOffStepIndex = maxSteps - 1
        },
      ),
    },
    maxSteps,
    getCacheWritesOffStepIndex: () => cacheWritesOffStepIndex,
  }
}

const FORCEABLE_SEARCH_TOOL_NAMES = [
  'web_search_brave',
  'web_search_exa',
  'web_search',
] as const

/**
 * The search tool an Auto web search send may force on its first step
 * (BES-549): Brave, Exa or DeepSeek's `web_search`, the follow-up function
 * tools that run inside the tool loop, so the model answers on a later
 * step. Provider-native search tools (`web_search_preview`) are not here:
 * they run inside one provider step and some providers cannot force them.
 */
export function findForceableSearchToolName(
  tools: FormattedTools['tools'],
): string | undefined {
  if (!tools) {
    return undefined
  }

  return FORCEABLE_SEARCH_TOOL_NAMES.find((toolName) => {
    return toolRequiresFollowUpTurn(tools[toolName])
  })
}

/**
 * Makes the first step of the tool loop call `toolName`, for an Auto web
 * search send that TypeSafe AI is confident needs a search (BES-549). Only
 * step 0 is forced: later steps keep the base preparation, so the model
 * reads the results and answers. Nothing is forced for a direct or gateway
 * Anthropic model, whose API refuses a forced tool with extended thinking,
 * for Qwen, Kimi or DeepSeek while the model thinks (`thinking`): Qwen
 * accepts only `auto` or `none` then, Kimi answers 400 to a named function,
 * and DeepSeek is unverified. Nothing is forced either when the base step
 * leaves the tool out of `activeTools`. The caller's instruction still asks
 * these models to search.
 */
export function withForcedFirstSearchStep(input: {
  base?: PrepareStepFunction<ToolSet>
  toolName: string
  thinking?: boolean
}): PrepareStepFunction<ToolSet> {
  return async (options) => {
    const prepared = input.base ? await input.base(options) : undefined

    if (options.stepNumber !== 0) {
      return prepared
    }

    const { model } = options
    const isAnthropic = typeof model === 'string'
      ? isAnthropicGatewayModelId(model)
      : model.provider.startsWith('anthropic')
        || isAnthropicGatewayModelId(model.modelId)

    if (isAnthropic) {
      return prepared
    }

    if (input.thinking && isThinkingToolChoiceLimitedModel(model)) {
      return prepared
    }

    if (
      prepared?.activeTools
      && !prepared.activeTools.includes(input.toolName)
    ) {
      return prepared
    }

    return {
      ...prepared,
      toolChoice: { type: 'tool' as const, toolName: input.toolName },
    }
  }
}

export function resolveToolLoopOptions(
  tools: FormattedTools['tools'],
  budget?: ToolLoopBudget,
): ToolLoopOptions | undefined {
  return resolveToolLoop(tools, budget)?.options
}

export function getToolLoopMaxSteps(
  tools: FormattedTools['tools'],
  budget?: ToolLoopBudget,
): number | undefined {
  return resolveToolLoop(tools, budget)?.maxSteps
}
