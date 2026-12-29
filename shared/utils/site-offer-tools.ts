import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { OffTools } from '#shared/utils/tool-switches'
import {
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
} from '#shared/utils/organization-features'

/**
 * What works in a chat that runs on a key of the site (BES-863). The site
 * admin switches it for each offer. The names are those of the switches of an
 * organization, so both pages call one thing the same. See "Tools of an offer"
 * in `docs/site-keys-and-default-models.md`.
 */

const NEEDS_LIMITS = 'It has its own price, and the spending limits do not '
  + 'count it yet.'

interface OfferSwitch {
  /** Until an admin chooses. */
  isOnAtFirst: boolean
  /** Fits into "The site does not pay for ...". */
  label: string
  /** Why nobody can turn it on yet. */
  lockedReason?: string
}

/**
 * Null is for what is no part of a chat on a key of the site: a service with
 * its own model, or a feature that uses no model. A new group of an
 * organization does not compile until it is here.
 */
const OFFER_SWITCHES: Readonly<
  Record<OrganizationFeatureGroupKey, OfferSwitch | null>
> = {
  'artifacts': { isOnAtFirst: true, label: 'artifacts' },
  'documents': { isOnAtFirst: true, label: 'documents' },
  'connectors': { isOnAtFirst: false, label: 'connectors' },
  'google': { isOnAtFirst: false, label: 'Google' },
  'skills': { isOnAtFirst: true, label: 'skills' },
  'web-search': {
    isOnAtFirst: false,
    label: 'the web search of the model',
    lockedReason: 'The model decides how often it searches, so nobody knows '
      + 'the highest price of an answer.',
  },
  'research': {
    isOnAtFirst: false,
    label: 'deep research',
    lockedReason: NEEDS_LIMITS,
  },
  'image-generation': {
    isOnAtFirst: false,
    label: 'images',
    lockedReason: NEEDS_LIMITS,
  },
  'high-reasoning': { isOnAtFirst: false, label: 'high reasoning' },
  'dictation': null,
  'voice-chat': null,
  'read-aloud': null,
  'memory': { isOnAtFirst: true, label: 'memory' },
  'code-execution': {
    isOnAtFirst: false,
    label: 'Run code',
    lockedReason: 'Files that people use with Run code are stored for a time '
      + 'in the provider account of this site.',
  },
  'background-tasks': { isOnAtFirst: false, label: 'background tasks' },
  'besidka-tools': { isOnAtFirst: false, label: 'Besidka tools' },
  'project-sharing': null,
}

/**
 * Memory here also covers what is known about a person, not only a project, and
 * a chat calls the tool Run code.
 */
const OFFER_TITLES: Partial<Record<OrganizationFeatureGroupKey, string>> = {
  'memory': 'Memory',
  'code-execution': 'Run code',
}

/** What differs from the words on the page of an organization. */
const OFFER_DESCRIPTIONS: Partial<
  Record<OrganizationFeatureGroupKey, string>
> = {
  'connectors': 'Remote MCP servers and apps that people connect.',
  'google': 'Drive, Docs, Sheets, Gmail and Calendar in a chat. Off also '
    + 'keeps chats that hold Google data away from these models.',
  'skills': 'Reusable instructions that people add to chats and projects. '
    + 'Their scripts always need an own key.',
  'web-search': 'The search of the provider. Brave and Exa work with the own '
    + 'key of a person.',
  'image-generation': 'Images that a model draws in a chat.',
  'memory': 'What Besidka remembers about a person and from the chats of a '
    + 'project.',
  'background-tasks': 'Long tasks that go on after a person closes the chat.',
  'besidka-tools': 'Tools that let a model use the Besidka data of a person.',
}

export type OfferTools = Partial<Record<OrganizationFeatureGroupKey, boolean>>

export type OffOfferTools = ReadonlySet<OrganizationFeatureGroupKey>

export const NO_OFF_OFFER_TOOLS: OffOfferTools = new Set()

export interface OfferToolSwitch {
  key: OrganizationFeatureGroupKey
  title: string
  description: string
  lockedReason: string | null
}

export const OFFER_TOOL_KEYS = ORGANIZATION_FEATURE_GROUP_KEYS
  .filter(key => OFFER_SWITCHES[key] !== null)

export function getOfferToolLabel(key: OrganizationFeatureGroupKey): string {
  return OFFER_SWITCHES[key]?.label ?? ORGANIZATION_FEATURE_GROUPS[key].noun
}

export function isOfferToolLocked(key: OrganizationFeatureGroupKey): boolean {
  return OFFER_SWITCHES[key]?.lockedReason !== undefined
}

export function listOfferToolSwitches(): OfferToolSwitch[] {
  return OFFER_TOOL_KEYS.map((key) => {
    const { description, title } = ORGANIZATION_FEATURE_GROUPS[key]

    return {
      key,
      title: OFFER_TITLES[key] ?? title,
      description: OFFER_DESCRIPTIONS[key] ?? description,
      lockedReason: OFFER_SWITCHES[key]?.lockedReason ?? null,
    }
  })
}

/**
 * Every switch with its state. `saved` is what the offer has in D1: nothing in
 * an offer from before BES-863, and no entry for a newer switch. A locked one
 * stays off, whatever is saved.
 */
export function readOfferTools(saved: unknown): OfferTools {
  const choices = new Map(
    saved !== null && typeof saved === 'object' ? Object.entries(saved) : [],
  )

  return Object.fromEntries(OFFER_TOOL_KEYS.map((key) => {
    const choice = choices.get(key)
    const isOn = typeof choice === 'boolean'
      ? choice
      : OFFER_SWITCHES[key]?.isOnAtFirst === true

    return [key, isOn && !isOfferToolLocked(key)]
  }))
}

export function listOffOfferTools(
  tools: OfferTools,
): OrganizationFeatureGroupKey[] {
  return OFFER_TOOL_KEYS.filter(key => tools[key] !== true)
}

/** Adds what an offer turned off to what is off in the space of the chat. */
export function withOffOfferReasoning(
  offTools: OffTools,
  offOfferTools: OffOfferTools = NO_OFF_OFFER_TOOLS,
): OffTools {
  return offOfferTools.has('high-reasoning')
    ? new Set([...offTools, 'high-reasoning' as const])
    : offTools
}
