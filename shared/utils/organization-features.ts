import type { FeatureKey } from '#shared/utils/features/registry'
import { getFeatureDefinition } from '#shared/utils/features/registry'

/**
 * What an organization can turn on or off for its members (BES-763). A group
 * is one or more features of the registry with everything under them, plus
 * what has no flag, such as project memory and the tools of a chat from
 * `shared/utils/tool-switches.ts`. See "Features and models" in
 * `docs/organizations.md`.
 */
export const ORGANIZATION_FEATURE_GROUP_KEYS = [
  'artifacts',
  'documents',
  'connectors',
  'google',
  'skills',
  'web-search',
  'research',
  'image-generation',
  'high-reasoning',
  'dictation',
  'voice-chat',
  'read-aloud',
  'memory',
  'code-execution',
  'background-tasks',
  'besidka-tools',
  'project-sharing',
] as const

export type OrganizationFeatureGroupKey
  = typeof ORGANIZATION_FEATURE_GROUP_KEYS[number]

export interface OrganizationFeatureGroup {
  title: string
  description: string
  /** Fits into "Acme turned off ...". */
  noun: string
  /** The features of the group. The ones under them follow. */
  flags: readonly FeatureKey[]
  /**
   * What a member turns on in Labs because it spends money. The organization
   * can turn it on for everyone, because its keys pay. A feature that asks
   * for the consent of the person, such as Google, never belongs here.
   */
  labs?: {
    title: string
    flags: readonly FeatureKey[]
  }
}

export const ORGANIZATION_FEATURE_GROUPS: Readonly<
  Record<OrganizationFeatureGroupKey, OrganizationFeatureGroup>
> = {
  'artifacts': {
    title: 'Artifacts',
    description: 'Interactive documents and small apps next to the chat.',
    noun: 'artifacts',
    flags: ['artifacts'],
    labs: {
      title: 'Artifacts that call a model',
      flags: ['artifacts.llm-bridge'],
    },
  },
  'documents': {
    title: 'Documents',
    description: 'PDF, Word, Excel and PowerPoint files made in a chat.',
    noun: 'documents',
    flags: ['documents'],
  },
  'connectors': {
    title: 'Connectors',
    description: 'Remote MCP servers and apps that members connect.',
    noun: 'connectors',
    flags: ['connectors'],
  },
  'google': {
    title: 'Google',
    description: 'Drive, Docs, Sheets, Gmail and Calendar in a chat.',
    noun: 'Google',
    flags: ['google.drive'],
  },
  'skills': {
    title: 'Skills',
    description: 'Reusable instructions that members add to chats and '
      + 'projects.',
    noun: 'skills',
    flags: ['skills'],
  },
  'web-search': {
    title: 'Web search',
    description: 'Chat models search the web, also with Brave and Exa. Deep '
      + 'research has its own switch.',
    noun: 'web search',
    flags: [],
  },
  'research': {
    title: 'Deep research',
    description: 'Long research runs that search the web and write a report.',
    noun: 'deep research',
    flags: ['research.custom', 'research.export', 'research.mcp'],
    labs: {
      title: 'Deep research on any model',
      flags: ['research.custom', 'research.custom.max'],
    },
  },
  'image-generation': {
    title: 'Image generation',
    description: 'Images that a model draws in a chat. Off also hides the '
      + 'models that only make images.',
    noun: 'image generation',
    flags: [],
  },
  'high-reasoning': {
    title: 'High reasoning',
    description: 'The High level, which thinks the longest and costs the '
      + 'most. Off leaves Low and Medium.',
    noun: 'high reasoning',
    flags: [],
  },
  'dictation': {
    title: 'Dictation',
    description: 'Members speak, and the text goes into the message.',
    noun: 'dictation',
    flags: ['voice-input'],
  },
  'voice-chat': {
    title: 'Voice chat',
    description: 'A spoken conversation with a model. With a key that has no '
      + 'live voice model it also needs Dictation and Read aloud.',
    noun: 'voice chat',
    flags: ['voice-chat'],
  },
  'read-aloud': {
    title: 'Read aloud',
    description: 'A voice reads the replies of a chat.',
    noun: 'read aloud',
    flags: ['read-aloud'],
  },
  'memory': {
    title: 'Project memory',
    description: 'What Besidka remembers from the chats of a project.',
    noun: 'project memory',
    flags: [],
  },
  'code-execution': {
    title: 'Code execution',
    description: 'Code that a model runs in the sandbox of its provider.',
    noun: 'code execution',
    flags: ['code-execution'],
    labs: {
      title: 'Code execution',
      flags: ['code-execution', 'code-execution.files'],
    },
  },
  'background-tasks': {
    title: 'Background tasks',
    description: 'Long tasks that go on after a member closes the chat.',
    noun: 'background tasks',
    flags: ['tool-approvals.background'],
    labs: {
      title: 'Background tasks',
      flags: ['tool-approvals.background'],
    },
  },
  'besidka-tools': {
    title: 'Besidka tools',
    description: 'Tools that let a model use the Besidka data of a member.',
    noun: 'Besidka tools',
    flags: ['besidka-tools'],
  },
  'project-sharing': {
    title: 'Sharing between members',
    description: 'Members share projects, chats, documents and artifacts with '
      + 'each other. Turning it off closes them for everybody but their '
      + 'owners.',
    noun: 'sharing between members',
    flags: [],
  },
}

/**
 * Features that an organization has no switch for. The test of this file
 * fails for a new feature that is neither here nor in a group.
 */
export const FEATURES_WITHOUT_ORGANIZATION_SWITCH: readonly FeatureKey[] = [
  'files.office',
  'tool-approvals',
  'auto-web-search.feedback',
  'feedback',
  'organizations',
  'organizations.create',
  'free-access',
  'ui.color-themes',
  'ui.side-panel-demo',
]

/**
 * `off` for nobody, `on` also turns on the part that a member else turns on
 * in Labs. Without a rule the group works as in the personal space.
 */
export const ORGANIZATION_FEATURE_RULES = ['off', 'on'] as const

export type OrganizationFeatureRule
  = typeof ORGANIZATION_FEATURE_RULES[number]

export type OrganizationFeatureRules
  = Partial<Record<OrganizationFeatureGroupKey, OrganizationFeatureRule>>

/** The choice on the page. `allowed` is the state without a rule. */
export const ORGANIZATION_FEATURE_STATES = ['off', 'allowed', 'on'] as const

export type OrganizationFeatureState
  = typeof ORGANIZATION_FEATURE_STATES[number]

export const ORGANIZATION_FEATURE_OFF_CODE = 'organization-feature-off'
export const ORGANIZATION_MODEL_OFF_CODE = 'organization-model-off'

export const ORGANIZATION_ALLOWED_MODELS_LIMIT = 200
export const ORGANIZATION_POLICY_EVENTS_LIMIT = 50

export const ORGANIZATION_POLICY_ACTIONS = [
  'feature-off',
  'feature-allowed',
  'feature-on',
  'models-chosen',
  'models-all',
  'price-limited',
  'price-any',
  'provider-off',
  'provider-on',
] as const

export type OrganizationPolicyAction
  = typeof ORGANIZATION_POLICY_ACTIONS[number]

/** Changes of the monthly limits. They share the record with the policy. */
export const ORGANIZATION_LIMIT_ACTIONS = [
  'limit-set',
  'limit-removed',
  'member-limit-set',
  'member-limit-none',
  'member-limit-default',
] as const

export type OrganizationLimitAction
  = typeof ORGANIZATION_LIMIT_ACTIONS[number]

/** Changes of the colors. They share the record with the policy too. */
export const ORGANIZATION_APPEARANCE_ACTIONS = [
  'color-theme-set',
  'member-colors-on',
  'member-colors-off',
  'color-mode-both',
  'color-mode-light',
  'color-mode-dark',
] as const

export type OrganizationAppearanceAction
  = typeof ORGANIZATION_APPEARANCE_ACTIONS[number]

/** Changes of the telemetry (BES-849), in the same record. */
export const ORGANIZATION_TELEMETRY_ACTIONS = [
  'telemetry-saved',
  'telemetry-replaced',
  'telemetry-deleted',
] as const

export type OrganizationTelemetryAction
  = typeof ORGANIZATION_TELEMETRY_ACTIONS[number]

const groupKeyByFlag = new Map<string, OrganizationFeatureGroupKey>(
  ORGANIZATION_FEATURE_GROUP_KEYS.flatMap((groupKey) => {
    return ORGANIZATION_FEATURE_GROUPS[groupKey].flags.map((flag) => {
      return [flag, groupKey] as const
    })
  }),
)

export function isOrganizationFeatureGroupKey(
  value: string,
): value is OrganizationFeatureGroupKey {
  return Object.hasOwn(ORGANIZATION_FEATURE_GROUPS, value)
}

/** The group of a feature, or of the closest feature above it. */
export function getOrganizationFeatureGroupKey(
  flag: string,
): OrganizationFeatureGroupKey | null {
  let key: string | undefined = flag

  while (key) {
    const groupKey = groupKeyByFlag.get(key)

    if (groupKey) {
      return groupKey
    }

    key = getFeatureDefinition(key)?.parent
  }

  return null
}

export function isLabsFeatureOfGroup(
  groupKey: OrganizationFeatureGroupKey,
  flag: string,
): boolean {
  const { labs } = ORGANIZATION_FEATURE_GROUPS[groupKey]

  return labs?.flags.some(labsFlag => labsFlag === flag) ?? false
}

/**
 * Dictation, voice chat and read aloud were one group until BES-848. A rule
 * that was saved for it counts for all three, until each has its own. Its
 * "on" turned on voice chat, which needs no switch of a member any more.
 */
export const LEGACY_VOICE_GROUP_KEY = 'voice'

export const LEGACY_VOICE_RULES: Readonly<
  Record<OrganizationFeatureRule, OrganizationFeatureRules>
> = {
  off: { 'dictation': 'off', 'voice-chat': 'off', 'read-aloud': 'off' },
  on: {},
}

/** For the record of changes, which still names the former voice group. */
export function getOrganizationFeatureTitle(key: string): string | null {
  if (key === LEGACY_VOICE_GROUP_KEY) {
    return 'Voice'
  }

  return isOrganizationFeatureGroupKey(key)
    ? ORGANIZATION_FEATURE_GROUPS[key].title
    : null
}

function isOrganizationFeatureRule(
  value: unknown,
): value is OrganizationFeatureRule {
  return ORGANIZATION_FEATURE_RULES.some(rule => rule === value)
}

/**
 * Drops what an older or newer version of the app may have written, also an
 * "on" of a group that has no Labs part any more.
 */
export function readOrganizationFeatureRules(
  value: unknown,
): OrganizationFeatureRules {
  if (value === null || typeof value !== 'object') {
    return {}
  }

  const saved = new Map(Object.entries(value))
  const voiceRule = saved.get(LEGACY_VOICE_GROUP_KEY)
  const ownRules = [...saved].filter(([key, rule]) => {
    return isOrganizationFeatureGroupKey(key)
      && isOrganizationFeatureRule(rule)
  })
  const rules: OrganizationFeatureRules = {
    ...(isOrganizationFeatureRule(voiceRule)
      ? LEGACY_VOICE_RULES[voiceRule]
      : {}),
    ...Object.fromEntries(ownRules),
  }

  return Object.fromEntries(Object.entries(rules).filter(([key, rule]) => {
    return rule !== 'on'
      || (isOrganizationFeatureGroupKey(key)
        && Boolean(ORGANIZATION_FEATURE_GROUPS[key].labs))
  }))
}
