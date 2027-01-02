import type { ProviderMeta } from '#shared/utils/provider-meta'

export type FeatureRole = 'admin' | 'tester'
export type FeatureStage = 'internal' | 'beta' | 'ga'
export type FeatureSpend = 'none' | 'foreground' | 'background'
export type FeatureOptIn = 'required' | 'none'
export type FeatureKeyKind = ProviderMeta['kind']

export interface FeatureRequirements {
  bindings: string[]
  keyKinds: FeatureKeyKind[]
}

export interface FeatureDefinition {
  key: string
  title: string
  description: string
  stage: FeatureStage
  available: boolean
  default: boolean
  allowRoles: FeatureRole[]
  spend: FeatureSpend
  optIn: FeatureOptIn
  requires: FeatureRequirements
  variants?: string[]
  exposeToClient: boolean
  parent?: string
  adminOnly?: boolean
}

export const FEATURE_ROLES: readonly FeatureRole[] = ['admin', 'tester']

export const RESERVED_FEATURE_OPT_IN_KEYS = ['experiments'] as const

export const EXPERIMENTS_OPT_IN_KEY = RESERVED_FEATURE_OPT_IN_KEYS[0]

type FeatureDefinitionInput
  = Pick<FeatureDefinition, 'key' | 'title' | 'description'>
    & Partial<Omit<FeatureDefinition, 'key' | 'title' | 'description'>>

function internalFeature<const Key extends string>(
  input: FeatureDefinitionInput & { key: Key },
): FeatureDefinition & { key: Key } {
  const spend = input.spend ?? 'none'
  const optIn = spend === 'none' ? input.optIn ?? 'none' : 'required'

  return {
    stage: 'internal',
    available: false,
    default: false,
    allowRoles: ['admin'],
    requires: { bindings: [], keyKinds: [] },
    exposeToClient: true,
    ...input,
    spend,
    optIn,
  }
}

function releasedFeature<const Key extends string>(
  input: FeatureDefinitionInput & { key: Key },
): FeatureDefinition & { key: Key } {
  return internalFeature({
    stage: 'ga',
    default: true,
    available: true,
    ...input,
  })
}

const featureList = [
  releasedFeature({
    key: 'artifacts',
    title: 'Artifacts',
    description: 'Interactive documents and apps rendered next to the chat.',
    available: true,
  }),
  releasedFeature({
    key: 'artifacts.react',
    title: 'React artifacts',
    description: 'Artifacts written as React components.',
    parent: 'artifacts',
    available: true,
  }),
  releasedFeature({
    key: 'artifacts.storage',
    title: 'Saved progress in artifacts',
    description: 'Artifacts that keep what you enter between visits.',
    parent: 'artifacts',
    available: true,
  }),
  releasedFeature({
    key: 'artifacts.llm-bridge',
    title: 'Artifacts that call a model',
    description: 'Artifacts that ask a model questions with your own '
      + 'provider or gateway keys. Nothing is sent until you allow it.',
    spend: 'foreground',
    requires: { bindings: [], keyKinds: ['provider'] },
    parent: 'artifacts',
    available: true,
  }),
  internalFeature({
    key: 'artifacts.share',
    title: 'Shared artifacts',
    description: 'Public links to an artifact.',
    parent: 'artifacts',
    available: true,
  }),
  releasedFeature({
    key: 'artifacts.mcp',
    title: 'Artifacts over MCP',
    description: 'Artifact tools on the MCP server.',
    exposeToClient: false,
    parent: 'artifacts',
    available: true,
  }),
  releasedFeature({
    key: 'documents',
    title: 'Documents',
    description: 'Generate downloadable documents from a chat.',
    requires: { bindings: ['DOC_RENDERER'], keyKinds: [] },
    available: true,
  }),
  releasedFeature({
    key: 'documents.pdf',
    title: 'PDF documents',
    description: 'Generate PDF files.',
    parent: 'documents',
    available: true,
  }),
  releasedFeature({
    key: 'documents.docx',
    title: 'Word documents',
    description: 'Generate DOCX files.',
    parent: 'documents',
    available: true,
  }),
  releasedFeature({
    key: 'documents.xlsx',
    title: 'Spreadsheets',
    description: 'Generate XLSX files.',
    parent: 'documents',
    available: true,
  }),
  releasedFeature({
    key: 'documents.pptx',
    title: 'Presentations',
    description: 'Generate PPTX files.',
    parent: 'documents',
    available: true,
  }),
  releasedFeature({
    key: 'documents.mcp',
    title: 'Documents over MCP',
    description: 'Document tools on the MCP server.',
    exposeToClient: false,
    parent: 'documents',
    available: true,
    requires: { bindings: ['DOC_RENDERER'], keyKinds: [] },
  }),
  releasedFeature({
    key: 'files.office',
    title: 'Office attachments',
    description: 'Attach Word, Excel and PowerPoint files to a chat.',
    requires: { bindings: ['DOC_RENDERER'], keyKinds: [] },
    available: true,
  }),
  releasedFeature({
    key: 'code-execution',
    title: 'Code execution',
    description: 'Run code in your AI provider\'s sandbox from a chat.',
    spend: 'foreground',
    requires: { bindings: [], keyKinds: ['provider'] },
    available: true,
  }),
  releasedFeature({
    key: 'code-execution.files',
    title: 'Code execution with files',
    description: 'Give the sandbox your chat files and save the files it makes.',
    spend: 'foreground',
    requires: { bindings: [], keyKinds: ['provider'] },
    parent: 'code-execution',
    available: true,
  }),
  internalFeature({
    key: 'code-execution.skills',
    title: 'Skills in code execution',
    description: 'Run skill scripts in the sandbox.',
    parent: 'code-execution',
  }),
  releasedFeature({
    key: 'research.custom',
    title: 'Deep research on any model',
    description: 'Search, read and write a report with your API keys.',
    spend: 'foreground',
    requires: { bindings: [], keyKinds: ['provider'] },
  }),
  releasedFeature({
    key: 'research.custom.max',
    title: 'Deep research, up to 200 sources',
    description: 'Longer deep research runs.',
    spend: 'foreground',
    requires: { bindings: [], keyKinds: ['provider'] },
    parent: 'research.custom',
  }),
  releasedFeature({
    key: 'research.export',
    title: 'Research export',
    description: 'Export a research report as a file.',
  }),
  releasedFeature({
    key: 'research.mcp',
    title: 'Research over MCP',
    description: 'Research tools on the MCP server.',
    exposeToClient: false,
  }),
  releasedFeature({
    key: 'connectors',
    title: 'Connectors',
    description: 'Connect remote MCP servers and apps to your chats.',
    available: true,
  }),
  releasedFeature({
    key: 'connectors.oauth',
    title: 'Connectors with sign-in',
    description: 'Connectors that sign in with OAuth.',
    parent: 'connectors',
    available: true,
  }),
  releasedFeature({
    key: 'connectors.registry',
    title: 'Connector directory',
    description: 'Pick connectors from a directory.',
    parent: 'connectors',
    available: true,
  }),
  internalFeature({
    key: 'connectors.native',
    title: 'Built-in connectors',
    description: 'Connectors built into Besidka.',
    spend: 'foreground',
    parent: 'connectors',
  }),
  releasedFeature({
    key: 'google.drive',
    title: 'Google Drive',
    description: 'Attach files from Google Drive.',
    optIn: 'required',
    available: true,
  }),
  releasedFeature({
    key: 'google.docs-edit',
    title: 'Edit Google Docs and Sheets in place',
    description: 'Suggest changes in, or replace the content of, a Google '
      + 'Doc, or change cells in a Google Sheet, that you picked and own and '
      + 'that is not shared with anyone. A shared '
      + 'Google Doc gets suggestions only.',
    parent: 'google.drive',
    available: true,
  }),
  releasedFeature({
    key: 'google.byo',
    title: 'Your own Google client',
    description: 'Connect Google with your own OAuth client.',
    parent: 'google.drive',
    optIn: 'required',
    available: true,
  }),
  releasedFeature({
    key: 'google.calendar',
    title: 'Google Calendar',
    description: 'List events, check free and busy time and create an event '
      + 'on your primary Google Calendar in a chat through your own Google '
      + 'client.',
    parent: 'google.byo',
    optIn: 'required',
    available: true,
  }),
  releasedFeature({
    key: 'google.gmail',
    title: 'Gmail',
    description: 'Search and read Gmail and write drafts in a chat through '
      + 'your own Google client.',
    parent: 'google.byo',
    optIn: 'required',
    available: true,
  }),
  releasedFeature({
    key: 'skills',
    title: 'Skills',
    description: 'Reusable instructions the model loads when it needs them.',
    available: true,
  }),
  releasedFeature({
    key: 'skills.import-url',
    title: 'Import skills from a link',
    description: 'Add a skill from a URL.',
    parent: 'skills',
    available: true,
  }),
  releasedFeature({
    key: 'skills.commands',
    title: 'Skill commands',
    description: 'Run a skill as a slash command from the chat input.',
    parent: 'skills',
    available: true,
  }),
  releasedFeature({
    key: 'skills.scripts',
    title: 'Skill scripts',
    description: 'Let Claude models run the scripts of your skills in '
      + 'Anthropic\'s code sandbox, on your own Anthropic key. Needs Code '
      + 'execution on. Anthropic bills container time after its free monthly '
      + 'allowance.',
    parent: 'skills',
    spend: 'foreground',
    optIn: 'required',
    requires: { bindings: [], keyKinds: ['provider'] },
    available: true,
  }),
  releasedFeature({
    key: 'tool-approvals',
    title: 'Tool approvals',
    description: 'Ask before a chat runs connector tools or writes after '
      + 'untrusted content.',
    available: true,
  }),
  internalFeature({
    key: 'tool-approvals.background',
    title: 'Finish tasks in the background',
    description: 'A long task with connectors or Besidka and Google tools '
      + 'goes on after you close the chat. It stops at your cost limit and '
      + 'waits when a tool needs your approval.',
    parent: 'tool-approvals',
    spend: 'background',
    available: true,
  }),
  releasedFeature({
    key: 'besidka-tools',
    title: 'Besidka tools',
    description: 'Let the model use your Besidka data and tools in chats, '
      + 'with your permission for each tool.',
    optIn: 'required',
    available: true,
  }),
  releasedFeature({
    key: 'auto-web-search.feedback',
    title: 'Auto web search feedback',
    description: 'Ask "Was skipping the search right?" under replies where Auto '
      + 'web search did not search, and keep the answers.',
    available: true,
  }),
  /**
   * Voice input spends the user's own key, but only on an explicit press of
   * the mic or a held Space, exactly like a chat send, which has no flag at
   * all. It is therefore declared `spend: 'none'` so it needs no Labs opt-in
   * and can be on for everyone (owner decision, BES-23 D13). Users turn it
   * off in Labs. Do not copy this exception to a flag that spends in the
   * background or without a direct user action.
   */
  releasedFeature({
    key: 'voice-input',
    title: 'Voice input',
    description: 'Dictate into the chat input with a speech-to-text model on '
      + 'your own provider or gateway key.',
    spend: 'none',
    optIn: 'none',
    requires: { bindings: [], keyKinds: ['provider'] },
    available: true,
  }),
  /**
   * A voice chat spends the user's own key, but only after an explicit press
   * of its button and, before the first one with a provider, an accepted
   * notice that the start route checks. So it needs no Labs opt-in either
   * (owner decision, 2027-01-02).
   */
  releasedFeature({
    key: 'voice-chat',
    title: 'Voice chat',
    description: 'Talk with your chat model out loud. The voice model runs on '
      + 'your own OpenAI, Google, xAI or Vercel AI Gateway key, and that '
      + 'provider bills it. Without one, your dictation model listens and '
      + 'your read aloud voice speaks.',
    spend: 'none',
    optIn: 'none',
    requires: { bindings: [], keyKinds: ['provider'] },
    available: true,
  }),
  /**
   * Read aloud spends the user's own key, but only on an explicit press of
   * "Read aloud", like voice input, so it needs no Labs opt-in (BES-704).
   */
  releasedFeature({
    key: 'read-aloud',
    title: 'Read aloud',
    description: 'Listen to a reply. The voice of the device is free, and a '
      + 'text to speech model runs on your own provider or gateway key.',
    spend: 'none',
    optIn: 'none',
    available: true,
  }),
  releasedFeature({
    key: 'feedback',
    title: 'Feedback',
    description: 'Send feedback and a star rating to the Besidka owner.',
    available: true,
  }),
  internalFeature({
    key: 'organizations',
    title: 'Organizations',
    description: 'Create or join an organization with its own members and '
      + 'roles.',
    available: true,
  }),
  /**
   * Decides who may create an organization. Everyone with `organizations`
   * can join one by invitation.
   */
  internalFeature({
    key: 'organizations.create',
    title: 'Create organizations',
    description: 'Create a new organization and become its owner.',
    parent: 'organizations',
    available: true,
  }),
  /**
   * The keys of the site and what people may use on them (BES-799). It is not
   * exposed yet, because there is nothing that a person could use.
   */
  internalFeature({
    key: 'free-access',
    title: 'Free access',
    description: 'Use the models and services that the site pays for, '
      + 'without an own key.',
    exposeToClient: false,
    available: true,
  }),
  internalFeature({
    key: 'ui.color-themes',
    title: 'Color themes',
    description: 'Choose the colors of Besidka in Preferences.',
    available: true,
  }),
  internalFeature({
    key: 'ui.side-panel-demo',
    title: 'Side panel demo',
    description: 'A demo of the right-hand side panel.',
    available: true,
  }),
] as const

export type FeatureKey = typeof featureList[number]['key']

export const FEATURE_REGISTRY = Object.fromEntries(
  featureList.map((definition) => {
    return [definition.key, definition]
  }),
) as Readonly<Record<FeatureKey, FeatureDefinition>>

export const FEATURE_KEYS = featureList.map((definition) => {
  return definition.key
}) as readonly FeatureKey[]

export function isFeatureKey(value: string): value is FeatureKey {
  return Object.hasOwn(FEATURE_REGISTRY, value)
}

export function getFeatureDefinition(
  key: string,
): FeatureDefinition | undefined {
  return isFeatureKey(key) ? FEATURE_REGISTRY[key] : undefined
}
