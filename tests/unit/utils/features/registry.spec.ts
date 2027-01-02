import { describe, expect, it } from 'vitest'
import {
  EXPERIMENTS_OPT_IN_KEY,
  FEATURE_KEYS,
  FEATURE_REGISTRY,
  getFeatureDefinition,
  isFeatureKey,
  RESERVED_FEATURE_OPT_IN_KEYS,
} from '#shared/utils/features/registry'
import { FEATURE_ROLES as SCHEMA_FEATURE_ROLES } from '~~/server/db/schemas/features'

const definitions = Object.values(FEATURE_REGISTRY)

const RELEASED_FEATURE_KEYS = [
  'artifacts',
  'artifacts.react',
  'artifacts.storage',
  'artifacts.llm-bridge',
  'artifacts.mcp',
  'documents',
  'documents.pdf',
  'documents.docx',
  'documents.xlsx',
  'documents.pptx',
  'documents.mcp',
  'files.office',
  'code-execution',
  'code-execution.files',
  'research.custom',
  'research.custom.max',
  'research.export',
  'research.mcp',
  'connectors',
  'connectors.oauth',
  'connectors.registry',
  'tool-approvals',
  'google.drive',
  'google.docs-edit',
  'google.byo',
  'google.calendar',
  'google.gmail',
  'skills',
  'skills.import-url',
  'skills.commands',
  'skills.scripts',
  'besidka-tools',
  'auto-web-search.feedback',
  'voice-input',
  'voice-chat',
  'read-aloud',
  'feedback',
] as const

describe('feature registry', () => {
  it('keys every entry by its own key', () => {
    for (const key of FEATURE_KEYS) {
      expect(FEATURE_REGISTRY[key].key).toBe(key)
    }

    expect(new Set(FEATURE_KEYS).size).toBe(FEATURE_KEYS.length)
  })

  it('uses dotted lower-case keys', () => {
    for (const key of FEATURE_KEYS) {
      expect(key).toMatch(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/)
    }
  })

  it('points every child at an existing parent that prefixes it', () => {
    for (const definition of definitions) {
      if (!definition.parent) {
        continue
      }

      expect(isFeatureKey(definition.parent), definition.key).toBe(true)
      expect(definition.key.startsWith(`${definition.parent.split('.')[0]}.`))
        .toBe(true)
    }
  })

  it('requires an opt-in for every feature that spends user keys', () => {
    for (const definition of definitions) {
      if (definition.spend !== 'none') {
        expect(definition.optIn, definition.key).toBe('required')
      }
    }
  })

  it('allows variants only on features that spend nothing (C4)', () => {
    for (const definition of definitions) {
      if (definition.variants?.length) {
        expect(definition.spend, definition.key).toBe('none')
      }
    }
  })

  it('never defines the reserved experiments key as a flag (C3)', () => {
    expect(EXPERIMENTS_OPT_IN_KEY).toBe('experiments')

    for (const reserved of RESERVED_FEATURE_OPT_IN_KEYS) {
      expect(isFeatureKey(reserved)).toBe(false)
      expect(getFeatureDefinition(reserved)).toBeUndefined()
    }
  })

  it('keeps every flag that is not released internal, off, admin-only', () => {
    const unreleased = definitions.filter((definition) => {
      return !RELEASED_FEATURE_KEYS.includes(definition.key)
    })

    expect(unreleased.length).toBeGreaterThan(0)

    for (const definition of unreleased) {
      expect(definition.stage, definition.key).toBe('internal')
      expect(definition.default, definition.key).toBe(false)
      expect(definition.allowRoles, definition.key).toEqual(['admin'])
    }
  })

  it('releases exactly the listed flags, available and on by default', () => {
    const released = definitions.filter((definition) => {
      return definition.default
    }).map((definition) => {
      return definition.key
    })

    expect([...released].sort()).toEqual([...RELEASED_FEATURE_KEYS].sort())

    for (const key of RELEASED_FEATURE_KEYS) {
      expect(FEATURE_REGISTRY[key], key).toEqual(expect.objectContaining({
        stage: 'ga',
        available: true,
        default: true,
        allowRoles: ['admin'],
      }))
    }
  })

  it('keeps an opt-in on every released flag that spends or shares data', () => {
    for (const key of RELEASED_FEATURE_KEYS) {
      const definition = FEATURE_REGISTRY[key]

      if (definition.spend !== 'none') {
        expect(definition.optIn, key).toBe('required')
      }
    }

    for (const key of [
      'google.drive',
      'google.byo',
      'google.gmail',
      'google.calendar',
      'besidka-tools',
      'code-execution',
      'code-execution.files',
      'research.custom',
      'research.custom.max',
      'skills.scripts',
    ] as const) {
      expect(FEATURE_REGISTRY[key].optIn, key).toBe('required')
    }
  })

  it('asks for no opt-in where each use starts with a press', () => {
    for (const key of ['voice-input', 'voice-chat', 'read-aloud'] as const) {
      expect(FEATURE_REGISTRY[key].spend, key).toBe('none')
      expect(FEATURE_REGISTRY[key].optIn, key).toBe('none')
    }
  })

  it('keeps public artifact links internal', () => {
    expect(FEATURE_REGISTRY['artifacts.share'].stage).toBe('internal')
    expect(FEATURE_REGISTRY['artifacts.share'].default).toBe(false)
  })

  it('opens saved progress, and asks for the AI bridge', () => {
    expect(FEATURE_REGISTRY['artifacts.storage'].optIn).toBe('none')
    expect(FEATURE_REGISTRY['artifacts.llm-bridge'].optIn).toBe('required')
  })

  it('exposes the side panel demo to the client', () => {
    expect(FEATURE_REGISTRY['ui.side-panel-demo'].exposeToClient).toBe(true)
  })

  it('keeps the shared roles in step with the schema enum', () => {
    expect(definitions.flatMap((definition) => {
      return definition.allowRoles
    }).every((role) => {
      return SCHEMA_FEATURE_ROLES.includes(role)
    })).toBe(true)
  })

  it('shows every feature that needs an opt-in in Labs', () => {
    const hidden = definitions.filter((definition) => {
      return definition.optIn === 'required' && !definition.exposeToClient
    })

    expect(hidden).toEqual([])
  })

  it('turns documents off wherever the renderer binding is missing', () => {
    expect(FEATURE_REGISTRY.documents.requires.bindings)
      .toEqual(['DOC_RENDERER'])
    expect(FEATURE_REGISTRY['documents.mcp'].requires.bindings)
      .toEqual(['DOC_RENDERER'])
  })

  it('gates Office attachments on the renderer binding', () => {
    const definition = FEATURE_REGISTRY['files.office']

    expect(definition.available).toBe(true)
    expect(definition.stage).toBe('ga')
    expect(definition.default).toBe(true)
    expect(definition.spend).toBe('none')
    expect(definition.requires.bindings).toEqual(['DOC_RENDERER'])
  })

  it('makes documents over MCP available so create_document can run', () => {
    expect(FEATURE_REGISTRY['documents.mcp'].available).toBe(true)
  })

  it('requires an opt-in on every Google flag and releases it', () => {
    for (const key of [
      'google.drive',
      'google.calendar',
      'google.byo',
      'google.gmail',
    ] as const) {
      expect(FEATURE_REGISTRY[key]).toEqual(expect.objectContaining({
        stage: 'ga',
        default: true,
        allowRoles: ['admin'],
        spend: 'none',
        optIn: 'required',
        exposeToClient: true,
      }))
    }
  })

  it('ships every Google flag', () => {
    expect(FEATURE_REGISTRY['google.drive'].available).toBe(true)
    expect(FEATURE_REGISTRY['google.byo'].available).toBe(true)
    expect(FEATURE_REGISTRY['google.gmail'].available).toBe(true)
    expect(FEATURE_REGISTRY['google.calendar'].available).toBe(true)
  })

  it('lists the own-client flags for anyone who has them, opt-in required',
    () => {
      const keys = ['google.byo', 'google.gmail', 'google.calendar'] as const

      for (const key of keys) {
        expect(FEATURE_REGISTRY[key].adminOnly, key).toBeUndefined()
        expect(FEATURE_REGISTRY[key].stage, key).toBe('ga')
        expect(FEATURE_REGISTRY[key].default, key).toBe(true)
        expect(FEATURE_REGISTRY[key].optIn, key).toBe('required')
      }
    })

  it('declares the Google flags after their parents', () => {
    const keys = Object.keys(FEATURE_REGISTRY)

    expect(keys.indexOf('google.drive'))
      .toBeLessThan(keys.indexOf('google.byo'))
    expect(keys.indexOf('google.byo'))
      .toBeLessThan(keys.indexOf('google.gmail'))
    expect(keys.indexOf('google.byo'))
      .toBeLessThan(keys.indexOf('google.calendar'))
  })

  it('nests Gmail and Calendar under the bring-your-own Google client', () => {
    expect(FEATURE_REGISTRY['google.drive'].parent).toBeUndefined()
    expect(FEATURE_REGISTRY['google.calendar'].parent).toBe('google.byo')
    expect(FEATURE_REGISTRY['google.byo'].parent).toBe('google.drive')
    expect(FEATURE_REGISTRY['google.gmail'].parent).toBe('google.byo')
  })

  it('treats prototype keys as unknown', () => {
    expect(isFeatureKey('constructor')).toBe(false)
    expect(getFeatureDefinition('toString')).toBeUndefined()
  })
})
