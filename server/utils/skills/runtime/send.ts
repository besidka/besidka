import type { ToolSet } from 'ai'
import type { KnowledgeTokenFamily } from '#shared/types/project-knowledge.d'
import { isAuthoredSkillSource } from '#shared/utils/skills-policy'
import { isBuiltinSkillId } from '#shared/utils/skills/builtin'
import {
  SKILL_ACTIVATION_SOURCE_JEV,
  findSkillInvocation,
  toSkillActivationPart,
} from '#shared/utils/skills/runtime'
import type {
  DataSkillActivationPart,
  SkillInvocationPartData,
} from '#shared/utils/skills/runtime'
import type { UntrustedContentGuard } from '~~/server/utils/ai/tool-loop'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  NO_BUILTIN_SKILL_ACCESS,
  listAvailableBuiltinSkills,
} from '~~/server/utils/skills/builtin-access'
import type { BuiltinSkillAccess } from '~~/server/utils/skills/builtin-access'
import { toBuiltinRuntimeRow } from '~~/server/utils/skills/runtime/builtin'
import { buildSkillCatalog } from '~~/server/utils/skills/runtime/catalog'
import {
  buildSkillInvocationBlock,
  createSkillInvocationUnavailableError,
} from '~~/server/utils/skills/runtime/invocation'
import type { LoadedSkillInvocation } from '~~/server/utils/skills/runtime/invocation'
import {
  findRunnableSkill,
  listCatalogSkills,
} from '~~/server/utils/skills/runtime/load'
import type { RuntimeSkillRow } from '~~/server/utils/skills/runtime/load'
import type { ProjectSkillsSend } from '~~/server/utils/skills/runtime/project'
import {
  buildActiveSkillsBlock,
  collectActivatedSkillIds,
  collectActivatedSkillNames,
} from '~~/server/utils/skills/runtime/reinject'
import { prepareProjectSkillsForSend } from '~~/server/utils/skills/runtime/project'
import { resolveSkillJevKv } from '~~/server/utils/skills/jev/store'
import { getSkillTools } from '~~/server/utils/skills/runtime/tools'
import type { SkillReadBucket } from '~~/server/utils/skills/versions/read'

type DbClient = ReturnType<typeof useDb>

export interface SkillsSend {
  tools: ToolSet
  toolsRegistered: boolean
  instructionBlock: string | null
  activeSkillsBlock: string | null
  invocationBlock: string | null
  holdsSkillText: boolean
  scriptCandidateSkillIds: string[]
  streamActivations: DataSkillActivationPart[]
  getToolActivations: () => ReturnType<
    ReturnType<typeof getSkillTools>['getActivations']
  >
}

type CatalogSkillRow = RuntimeSkillRow & {
  preferred: boolean
  builtin?: boolean
}

function mergeCatalogSkills(
  autoSkills: readonly RuntimeSkillRow[],
  projectSkills: ProjectSkillsSend,
): CatalogSkillRow[] {
  const loadedIds = new Set(projectSkills.loadedSkillIds)
  const preferredIds = new Set(
    projectSkills.preferredSkills.map(skill => skill.id),
  )
  const merged = autoSkills
    .filter(skill => !loadedIds.has(skill.id))
    .map((skill) => {
      return { ...skill, preferred: preferredIds.has(skill.id) }
    })
  const mergedIds = new Set(merged.map(skill => skill.id))

  for (const skill of projectSkills.preferredSkills) {
    if (!mergedIds.has(skill.id) && !loadedIds.has(skill.id)) {
      merged.push({ ...skill, preferred: true })
    }
  }

  return merged
}

const EMPTY_SKILLS_SEND: SkillsSend = {
  tools: {},
  toolsRegistered: false,
  instructionBlock: null,
  activeSkillsBlock: null,
  invocationBlock: null,
  holdsSkillText: false,
  scriptCandidateSkillIds: [],
  streamActivations: [],
  getToolActivations: () => [],
}

/**
 * Everything skills add to one send, behind the `skills` flag and nothing
 * for a user without skills:
 *
 * - the catalog of the enabled, model-invocable skills and the two tools,
 *   only when the model supports tool calling and the catalog is not empty;
 * - the skill the user attached to this message (`data-skill-invocation`),
 *   as text for the latest user turn, which works without tool calling;
 * - the skills pinned to the chat's project: the always-loaded ones as a
 *   `<project_skills>` block (every send, also without tool calling), the
 *   preferred ones first in the catalog, whatever their invocation mode;
 *   an Off, unreviewed or broken skill never loads;
 * - the skills the chat keeps active (`data-skill-activation` parts of
 *   earlier answers, plus the attached one when it is Auto), as an
 *   `<active_skills>` block, which is also added when tool calling is off.
 *
 * - the skill TypeSafe AI picked for this message (`jevSelection`, only when
 *   the user attached none), injected like an attachment but worded as
 *   Besidka's match, and never stored on the user message; a skill that
 *   cannot be read is skipped without an error, since the model still has
 *   the catalog. The pick applies to this send only: its activation part
 *   (`source: 'jev'`) shows the step but is never read back as active;
 * - `preloadedCatalogSkills`, the Auto skills the send path already read for
 *   the skill selector, so the catalog is not read twice;
 * - the built-in Google skills (`builtinAccess`), for a user with Google
 *   Drive connected and Run code access: they keep an earlier activation
 *   alive and run when attached, but join the catalog (and the tool enum)
 *   only when Run code is on for this send (`isCodeExecutionActive`). They
 *   are read from the repository, never from D1 or R2, and never go to the
 *   project pins, the skill selector, the highlight notices or the provider
 *   container.
 *
 * It never adds a tool other than the two skill tools, whatever a skill
 * says. A user who attached a skill that cannot be read gets the generic
 * 400 for a new message; a stored message just runs without it.
 */
export async function prepareSkillsForSend(input: {
  db: DbClient
  getBucket: () => SkillReadBucket
  userId: number
  projectId?: string | null
  isSkillsActive: boolean
  isToolCallingAllowed: boolean
  family: KnowledgeTokenFamily
  storedMessages: ReadonlyArray<{ role: string, parts: unknown[] }>
  newMessageParts: readonly unknown[]
  userMessageText: string | null
  isStoredUserMessage: boolean
  preloadedInvocation?: LoadedSkillInvocation | null
  jevSelection?: SkillInvocationPartData | null
  preloadedCatalogSkills?: readonly RuntimeSkillRow[] | null
  builtinAccess?: BuiltinSkillAccess
  isCodeExecutionActive?: boolean
  guard?: UntrustedContentGuard
  logger: LoggerLike
}): Promise<SkillsSend> {
  if (!input.isSkillsActive) {
    return EMPTY_SKILLS_SEND
  }

  const { db, userId, family, logger } = input
  const bucket = input.getBucket()
  const builtinSkills = (await listAvailableBuiltinSkills({
    db,
    userId,
    access: input.builtinAccess ?? NO_BUILTIN_SKILL_ACCESS,
  })).map(toBuiltinRuntimeRow)
  const catalogBuiltinSkills: CatalogSkillRow[] = input.isCodeExecutionActive
    ? builtinSkills.map((skill) => {
      return { ...skill, preferred: false, builtin: true }
    })
    : []
  const invocation = findSkillInvocation(input.newMessageParts)
  const jevInvocation = invocation ? null : input.jevSelection ?? null
  const attachedInvocation = invocation ?? jevInvocation
  const isAttachedBuiltinDenied = !!attachedInvocation
    && isBuiltinSkillId(attachedInvocation.skillId)
    && !builtinSkills.some((skill) => {
      return skill.id === attachedInvocation.skillId
    })
  const invocationResult = attachedInvocation && !isAttachedBuiltinDenied
    ? await buildSkillInvocationBlock({
      db,
      bucket,
      userId,
      invocation: attachedInvocation,
      argumentsText: input.userMessageText ?? '',
      family,
      preloaded: invocation ? input.preloadedInvocation : null,
      invokedBy: jevInvocation ? 'jev' : 'user',
      logger,
    })
    : null

  if (invocation && !invocationResult && !input.isStoredUserMessage) {
    throw createSkillInvocationUnavailableError()
  }

  const streamActivations: DataSkillActivationPart[] = invocationResult
    && invocationResult.keepsActive
    ? [toSkillActivationPart(
      {
        skillId: invocationResult.skillId,
        name: invocationResult.name,
        version: invocationResult.version,
      },
      undefined,
      jevInvocation ? SKILL_ACTIVATION_SOURCE_JEV : undefined,
    )]
    : []
  const projectSkills = await prepareProjectSkillsForSend({
    db,
    bucket,
    userId,
    projectId: input.projectId ?? null,
    family,
    skipSkillIds: new Set(
      invocationResult ? [invocationResult.skillId] : [],
    ),
    logger,
  })
  const activatedSkillIds = collectActivatedSkillIds(
    input.storedMessages,
    streamActivations.map(part => part.data.skillId),
  )
  const active = await buildActiveSkillsBlock({
    db,
    bucket,
    userId,
    skillIds: activatedSkillIds,
    skillNames: collectActivatedSkillNames(input.storedMessages),
    skipSkillIds: new Set([
      ...(invocationResult ? [invocationResult.skillId] : []),
      ...projectSkills.loadedSkillIds,
    ]),
    pinnedSkillIds: projectSkills.pinnedSkillIds,
    builtinSkills,
    family,
    logger,
  })
  const catalogSkills: CatalogSkillRow[] = input.isToolCallingAllowed
    ? [
      ...mergeCatalogSkills(
        input.preloadedCatalogSkills
        ?? await listCatalogSkills(db, userId),
        projectSkills,
      ),
      ...catalogBuiltinSkills,
    ]
    : []
  const catalog = buildSkillCatalog({ skills: catalogSkills, family })
  let toolSkills: RuntimeSkillRow[] = catalogSkills
  let toolsRun: ReturnType<typeof getSkillTools> | null = null

  if (catalog && projectSkills.loadedSkills.length > 0) {
    toolSkills = [...toolSkills, ...projectSkills.loadedSkills]
  }

  if (catalog && invocationResult) {
    const invokedRow = toolSkills.some((skill) => {
      return skill.id === invocationResult.skillId
    })
      ? null
      : isBuiltinSkillId(invocationResult.skillId)
        ? builtinSkills.find((skill) => {
          return skill.id === invocationResult.skillId
        }) ?? null
        : await findRunnableSkill(db, userId, invocationResult.skillId)

    toolSkills = invokedRow ? [...toolSkills, invokedRow] : toolSkills
  }

  if (catalog) {
    toolsRun = getSkillTools({
      db,
      bucket,
      userId,
      skills: toolSkills,
      activeSkillIds: new Set([
        ...(active?.activeSkillIds ?? []),
        ...projectSkills.loadedSkillIds,
        ...(invocationResult ? [invocationResult.skillId] : []),
      ]),
      family,
      guard: input.guard,
      kv: resolveSkillJevKv(),
      logger,
    })
  }

  const catalogHoldsImportedText = catalog !== null
    && catalogSkills.some((skill) => {
      return !skill.builtin && !isAuthoredSkillSource(skill.sourceKind)
    })
  const instructionBlock = [
    projectSkills.block,
    catalog?.block,
    active?.block,
  ]
    .filter((block): block is string => !!block)
    .join('\n\n') || null
  const activeSkillsBlock = [projectSkills.block, active?.block]
    .filter((block): block is string => !!block)
    .join('\n\n') || null

  logger.set({
    attributes: {
      skills: {
        catalogSize: catalogSkills.length,
        catalogDetail: catalog?.detail ?? null,
        catalogTokens: catalog?.tokens ?? 0,
        toolsRegistered: toolsRun !== null,
        invoked: invocationResult !== null,
        selectedByJev: jevInvocation !== null && invocationResult !== null,
        activeCount: active?.activeSkillIds.length ?? 0,
        activeUnavailable: active?.unavailable ?? 0,
        projectLoaded: projectSkills.loadedSkillIds.length,
        projectPreferred: projectSkills.preferredSkills.length,
        activeOmitted: active?.omitted ?? 0,
        catalogHoldsImportedText,
        builtinAvailable: builtinSkills.length,
        builtinInCatalog: catalogBuiltinSkills.length > 0
          && catalog !== null,
      },
    },
  })

  return {
    tools: toolsRun?.tools ?? {},
    toolsRegistered: toolsRun !== null,
    instructionBlock,
    activeSkillsBlock,
    invocationBlock: invocationResult?.block ?? null,
    holdsSkillText: active !== null
      || projectSkills.block !== null
      || invocationResult !== null,
    scriptCandidateSkillIds: [...new Set([
      ...toolSkills.map(skill => skill.id),
      ...(active?.activeSkillIds ?? []),
      ...projectSkills.loadedSkillIds,
      ...(invocationResult ? [invocationResult.skillId] : []),
    ])].filter(skillId => !isBuiltinSkillId(skillId)),
    streamActivations: [...streamActivations, ...projectSkills.activations],
    getToolActivations: toolsRun?.getActivations ?? (() => []),
  }
}
