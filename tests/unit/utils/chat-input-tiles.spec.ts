import { describe, expect, it } from 'vitest'
import type { ChatInputToolsState } from '~/types/chat-input-tools'
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'
import {
  buildChatInputTiles,
  countSelectedConnectors,
  buildGoogleLinkTile,
  getChatInputTileToneClass,
  getReasoningLevelLabel,
  getWebSearchValueLabel,
  isAutoWebSearchActive,
} from '~/utils/chat-input-tiles'

type StateOverrides = {
  [Key in keyof ChatInputToolsState]?: ChatInputToolsState[Key] extends object
    ? Partial<ChatInputToolsState[Key]> | ChatInputToolsState[Key]
    : ChatInputToolsState[Key]
}

function createState(overrides: StateOverrides = {}): ChatInputToolsState {
  const base: ChatInputToolsState = {
    isNewChat: true,
    webSearch: {
      visible: true,
      selected: 'off',
      options: [],
      isToolCallingSupported: true,
      exaSearchLevel: 'auto',
      isAutoAvailable: false,
      isAutoPreferred: false,
      modelId: 'gemini-3.1-pro',
      billingProviderId: 'google',
    },
    reasoning: {
      visible: true,
      mode: 'configurable',
      level: 'medium',
      levels: ['low', 'medium', 'high'],
      canDisable: true,
      capability: { mode: 'levels', levels: ['low', 'medium', 'high'] },
      defaultLevel: 'medium',
    },
    image: {
      supported: true,
      enabled: false,
      required: false,
    },
    files: {
      visible: true,
      count: 0,
    },
    artifacts: {
      visible: false,
      attached: [],
    },
    project: {
      visible: true,
      context: null,
    },
    memory: {
      excluded: false,
    },
    research: null,
    isDeepResearchModel: false,
    isResearchJobActive: false,
    isCapabilityResolved: true,
  }

  return {
    ...base,
    ...overrides,
    webSearch: { ...base.webSearch, ...overrides.webSearch },
    reasoning: { ...base.reasoning, ...overrides.reasoning },
    image: { ...base.image, ...overrides.image },
    files: { ...base.files, ...overrides.files },
    artifacts: { ...base.artifacts, ...overrides.artifacts },
    project: { ...base.project, ...overrides.project },
    memory: { ...base.memory, ...overrides.memory },
  } as ChatInputToolsState
}

function tileIds(state: ChatInputToolsState): string[] {
  return buildChatInputTiles(state).map(tile => tile.id)
}

describe('buildChatInputTiles', () => {
  it('returns nothing for a new chat on product defaults', () => {
    expect(buildChatInputTiles(createState())).toEqual([])
  })

  it('returns nothing until the model capabilities resolve', () => {
    const state = createState({
      isCapabilityResolved: false,
      project: { context: { id: 'p1', name: 'Roadmap' } },
      memory: { excluded: true },
      webSearch: { selected: 'web_search_brave' },
      reasoning: { level: 'high' },
    })

    expect(buildChatInputTiles(state)).toEqual([])
  })

  it('orders project, memory, image tiles', () => {
    const state = createState({
      project: { context: { id: 'p1', name: 'Roadmap' } },
      memory: { excluded: true },
      image: { enabled: true },
      webSearch: { visible: false, selected: 'off' },
      reasoning: { visible: false },
    })

    expect(tileIds(state)).toEqual(['project', 'memory', 'image'])
  })

  it('orders project, memory, search and reasoning tiles', () => {
    const state = createState({
      project: { context: { id: 'p1', name: 'Roadmap' } },
      memory: { excluded: true },
      webSearch: { selected: 'web_search' },
      reasoning: { level: 'high' },
    })

    expect(tileIds(state)).toEqual([
      'project',
      'memory',
      'search',
      'reasoning',
    ])
  })

  it('describes the project tile with the project name and a remove label',
    () => {
      const [tile] = buildChatInputTiles(createState({
        project: { context: { id: 'p1', name: 'Q4 launch roadmap' } },
      }))

      expect(tile).toMatchObject({
        id: 'project',
        section: 'add',
        caption: 'Project',
        value: 'Q4 launch roadmap',
        ariaLabel: 'Project: Q4 launch roadmap',
        removeLabel: 'Remove project',
        icon: { kind: 'icon', name: 'lucide:folder' },
      })
    })

  it('shows a neutral Memory off tile only when memory is excluded', () => {
    expect(tileIds(createState({ memory: { excluded: false } })))
      .toEqual([])
    expect(tileIds(createState({ memory: { excluded: null } })))
      .toEqual([])

    const [tile] = buildChatInputTiles(createState({
      memory: { excluded: true },
    }))

    expect(tile).toMatchObject({
      id: 'memory',
      caption: 'Memory',
      value: 'Off',
      isNeutral: true,
      removeLabel: 'Use memory again',
      icon: { kind: 'icon', name: 'lucide:book-x' },
    })
  })

  it('makes the image tile non-removable and locked when image generation '
    + 'is required', () => {
    const [tile] = buildChatInputTiles(createState({
      image: { enabled: true, required: true },
      webSearch: { visible: false },
      reasoning: { visible: false },
    }))

    expect(tile).toMatchObject({
      id: 'image',
      caption: 'Mode',
      value: 'Image generation',
      chipLabel: 'Image generation',
      ariaLabel: 'Image generation is always on for this model',
      removeLabel: null,
      isLocked: true,
    })
    expect(tile?.value).not.toMatch(/required/i)
  })

  it('lets the user remove an optional image tile', () => {
    const [tile] = buildChatInputTiles(createState({
      image: { enabled: true },
      webSearch: { visible: false },
      reasoning: { visible: false },
    }))

    expect(tile).toMatchObject({
      caption: 'Mode',
      value: 'Image generation',
      chipLabel: 'Image generation',
      ariaLabel: 'Image generation is on',
      removeLabel: 'Turn off image generation',
      isLocked: false,
    })
  })

  it('hides search and reasoning tiles while their sections are hidden', () => {
    const state = createState({
      image: { enabled: true },
      webSearch: { visible: false, selected: 'web_search_brave' },
      reasoning: { visible: false, level: 'high' },
    })

    expect(tileIds(state)).toEqual(['image'])
  })

  it('shows only the deep research tile family for a research model', () => {
    const state = createState({
      isDeepResearchModel: true,
      research: {
        tier: 'thorough',
        assistModel: 'o4-mini',
        costEstimate: '~$1',
        timeEstimate: '5-30 min',
      },
      project: { context: { id: 'p1', name: 'Roadmap' } },
      image: { enabled: true },
      webSearch: { selected: 'web_search' },
      reasoning: { level: 'high' },
    })
    const tiles = buildChatInputTiles(state)

    expect(tiles.map(tile => tile.id)).toEqual(['project', 'deep-research'])
    expect(tiles[1]).toMatchObject({
      removeLabel: null,
      ariaLabel: 'Deep research is on for this model — ~$1 · 5-30 min',
    })
  })

  it('marks the deep research tile disabled while a job runs', () => {
    const [tile] = buildChatInputTiles(createState({
      isDeepResearchModel: true,
      isResearchJobActive: true,
    }))

    expect(tile?.isDisabled).toBe(true)
  })

  describe('search tile', () => {
    it('uses the globe for built-in search', () => {
      const [tile] = buildChatInputTiles(createState({
        webSearch: { selected: 'web_search' },
      }))

      expect(tile).toMatchObject({
        caption: 'Web search',
        value: 'Built-in',
        icon: { kind: 'icon', name: 'lucide:globe' },
        ariaLabel: 'Web search: Built-in',
        removeLabel: 'Turn off web search',
        isAuto: false,
      })
    })

    it('uses the provider icon for Brave', () => {
      const [tile] = buildChatInputTiles(createState({
        webSearch: { selected: 'web_search_brave' },
      }))

      expect(tile).toMatchObject({
        value: 'Brave',
        icon: { kind: 'provider', providerId: 'brave' },
      })
    })

    it('names the Exa depth', () => {
      const [tile] = buildChatInputTiles(createState({
        webSearch: { selected: 'web_search_exa', exaSearchLevel: 'deep' },
      }))

      expect(tile).toMatchObject({
        value: 'Exa · Deep',
        icon: { kind: 'provider', providerId: 'exa' },
        chipLabel: 'Search: Exa · Deep',
      })
    })

    it('keeps the provider and adds the Auto caption while Auto is active',
      () => {
        const [tile] = buildChatInputTiles(createState({
          webSearch: {
            selected: 'web_search_brave',
            isAutoAvailable: true,
            isAutoPreferred: true,
          },
        }))

        expect(tile).toMatchObject({
          caption: 'Auto search',
          value: 'Brave',
          isAuto: true,
          ariaLabel: 'Auto web search: Brave',
          icon: { kind: 'provider', providerId: 'brave' },
        })
      })

    it('ignores a preferred Auto that is not available', () => {
      const [tile] = buildChatInputTiles(createState({
        webSearch: {
          selected: 'web_search',
          isAutoAvailable: false,
          isAutoPreferred: true,
        },
      }))

      expect(tile?.isAuto).toBe(false)
      expect(tile?.caption).toBe('Web search')
    })
  })

  describe('reasoning tile', () => {
    it('is hidden when the level equals the saved default', () => {
      expect(tileIds(createState({
        reasoning: { level: 'low', defaultLevel: 'low' },
      }))).toEqual([])
    })

    it('appears when the level differs from the saved default', () => {
      const [tile] = buildChatInputTiles(createState({
        reasoning: { level: 'high', defaultLevel: 'low' },
      }))

      expect(tile).toMatchObject({
        id: 'reasoning',
        section: 'reasoning',
        value: 'High',
        removeLabel: null,
        ariaLabel: 'Reasoning: High. Your default is Low.',
        icon: { kind: 'reasoning', level: 'high' },
      })
    })

    it('appears when the model cannot honor the saved default', () => {
      const [tile] = buildChatInputTiles(createState({
        reasoning: {
          level: 'off',
          defaultLevel: 'off',
          canDisable: false,
          capability: {
            mode: 'levels',
            levels: ['low', 'medium', 'high'],
            cannotDisable: true,
            defaultLevel: 'medium',
          },
        },
      }))

      expect(tile?.value).toBe('Medium')
    })

    it('shows a forced level when the product default is off', () => {
      const [tile] = buildChatInputTiles(createState({
        reasoning: {
          level: 'medium',
          defaultLevel: 'off',
          canDisable: false,
          capability: {
            mode: 'levels',
            levels: ['low', 'medium', 'high'],
            cannotDisable: true,
            defaultLevel: 'medium',
          },
        },
      }))

      expect(tile).toMatchObject({
        value: 'Medium',
        ariaLabel: 'Reasoning: Medium. Your default is Off.',
      })
    })

    it('labels a toggle-mode model On', () => {
      const [tile] = buildChatInputTiles(createState({
        reasoning: {
          level: 'medium',
          defaultLevel: 'off',
          levels: ['medium'],
          capability: { mode: 'toggle' },
        },
      }))

      expect(tile?.value).toBe('On')
    })

    it('never shows for always-on or non-reasoning models', () => {
      expect(tileIds(createState({
        reasoning: { mode: 'always-on', level: 'high', defaultLevel: 'off' },
      }))).toEqual([])
      expect(tileIds(createState({
        reasoning: { mode: 'none', level: 'high', defaultLevel: 'off' },
      }))).toEqual([])
    })
  })
})

describe('code execution tile', () => {
  it('adds a Run code tile after search when the tool is on', () => {
    const state = createState({
      webSearch: { selected: 'web_search' },
    })
    const tiles = buildChatInputTiles({
      ...state,
      codeExecution: {
        visible: true,
        enabled: true,
        providerId: 'anthropic',
      },
    })

    expect(tiles.map(tile => tile.id)).toEqual(['search', 'code'])
    expect(tiles[1]).toMatchObject({
      id: 'code',
      section: 'code',
      icon: { kind: 'icon', name: 'lucide:square-terminal' },
      chipLabel: 'Run code',
      value: 'Run code',
      ariaLabel: 'Run code is on for the next message',
      removeLabel: 'Turn off run code',
      isNeutral: false,
      isLocked: false,
    })
  })

  it('adds no tile while the tool is off or the row is hidden', () => {
    const state = createState()

    expect(tileIds({
      ...state,
      codeExecution: { visible: true, enabled: false, providerId: 'openai' },
    })).toEqual([])
    expect(tileIds({
      ...state,
      codeExecution: { visible: false, enabled: true, providerId: 'openai' },
    })).toEqual([])
    expect(tileIds(state)).toEqual([])
  })

  it('adds no tile while Run code is blocked in Chat tool permissions', () => {
    expect(tileIds({
      ...createState(),
      codeExecution: {
        visible: true,
        enabled: true,
        blocked: true,
        providerId: 'openai',
      },
    })).not.toContain('code')
  })

  it('adds no tile for a deep research model', () => {
    expect(tileIds({
      ...createState({ isDeepResearchModel: true }),
      codeExecution: { visible: true, enabled: true, providerId: 'openai' },
    })).not.toContain('code')
  })
})

describe('chat input tile helpers', () => {
  it('formats web search values', () => {
    expect(getWebSearchValueLabel('web_search', 'auto')).toBe('Built-in')
    expect(getWebSearchValueLabel('web_search_brave', 'auto')).toBe('Brave')
    expect(getWebSearchValueLabel('web_search_exa', 'lite'))
      .toBe('Exa · Lite')
  })

  it('formats reasoning labels', () => {
    expect(getReasoningLevelLabel('high', false)).toBe('High')
    expect(getReasoningLevelLabel('high', true)).toBe('On')
    expect(getReasoningLevelLabel('off', true)).toBe('Off')
  })

  it('reports Auto as active only with a provider selected', () => {
    const { webSearch } = createState({
      webSearch: { isAutoAvailable: true, isAutoPreferred: true },
    })

    expect(isAutoWebSearchActive(webSearch)).toBe(false)
    expect(isAutoWebSearchActive({ ...webSearch, selected: 'web_search' }))
      .toBe(true)
  })

  it('picks a neutral tone for neutral tiles', () => {
    expect(getChatInputTileToneClass({ isNeutral: true }))
      .toContain('bg-base-content/7')
    expect(getChatInputTileToneClass({ isNeutral: false }))
      .toContain('bg-accent/10')
  })

  it('darkens both tones in the dark theme to keep the text legible', () => {
    expect(getChatInputTileToneClass({ isNeutral: true }))
      .toContain('dark:bg-base-300/40')
    expect(getChatInputTileToneClass({ isNeutral: false }))
      .toContain('dark:bg-(--color-accent-bg)/60')
  })
})

describe('buildChatInputTiles artifact tiles', () => {
  const attached = [
    { artifactId: 'a1', version: 3, kind: 'html' as const, title: 'Quiz' },
    { artifactId: 'a2', version: 1, kind: 'mermaid' as const, title: 'Flow' },
  ]

  it('adds one removable tile per attached artifact after the settings',
    () => {
      const state = createState({
        memory: { excluded: true },
        artifacts: { visible: true, attached },
      })

      expect(tileIds(state)).toEqual([
        'memory',
        'artifact-a1',
        'artifact-a2',
      ])

      const [tile] = buildChatInputTiles(state).filter((candidate) => {
        return candidate.id === 'artifact-a1'
      })

      expect(tile).toMatchObject({
        section: 'add',
        icon: { kind: 'icon', name: 'lucide:app-window' },
        caption: 'HTML',
        value: 'Quiz',
        chipLabel: 'Artifact: Quiz',
        removeLabel: 'Remove Quiz',
        isNeutral: false,
      })
      expect(tile?.ariaLabel).toBe(
        'Attached artifact: Quiz, HTML, version 3',
      )
    })

  it('adds nothing when the artifacts feature is not available', () => {
    const state = createState({
      artifacts: { visible: false, attached },
    })

    expect(tileIds(state)).toEqual([])
  })

  it('shows them before the model capabilities resolve, settings do not',
    () => {
      const state = createState({
        isCapabilityResolved: false,
        memory: { excluded: true },
        artifacts: { visible: true, attached },
      })

      expect(tileIds(state)).toEqual(['artifact-a1', 'artifact-a2'])
    })
})

describe('buildChatInputTiles skill tile', () => {
  const selected = {
    skillId: 'skl1',
    name: 'writing-style',
    version: 3,
    source: 'menu' as const,
  }

  it('adds one removable tile with the sparkles icon, the caption Skill and the name', () => {
    const state = createState({
      skills: { visible: true, items: [], selected },
    } as Partial<ChatInputToolsState>)
    const [tile] = buildChatInputTiles(state).filter((candidate) => {
      return candidate.id === 'skill'
    })

    expect(tile).toMatchObject({
      section: 'skills',
      icon: { kind: 'icon', name: 'lucide:sparkles' },
      caption: 'Skill',
      value: 'writing-style',
      chipLabel: 'Skill: writing-style',
      removeLabel: 'Remove skill writing-style',
      isNeutral: false,
    })
  })

  it('comes after the settings and before the attached artifacts', () => {
    const state = createState({
      memory: { excluded: true },
      skills: { visible: true, items: [], selected },
      artifacts: {
        visible: true,
        attached: [{
          artifactId: 'a1',
          version: 1,
          kind: 'html' as const,
          title: 'Quiz',
        }],
      },
    } as Partial<ChatInputToolsState>)

    expect(tileIds(state)).toEqual(['memory', 'skill', 'artifact-a1'])
  })

  it('shows before the model capabilities resolve, like artifacts', () => {
    const state = createState({
      isCapabilityResolved: false,
      memory: { excluded: true },
      skills: { visible: true, items: [], selected },
    } as Partial<ChatInputToolsState>)

    expect(tileIds(state)).toEqual(['skill'])
  })

  it('adds nothing without a skill, or when the section is not visible', () => {
    expect(tileIds(createState({
      skills: { visible: true, items: [], selected: null },
    } as Partial<ChatInputToolsState>))).toEqual([])
    expect(tileIds(createState({
      skills: { visible: false, items: [], selected },
    } as Partial<ChatInputToolsState>))).toEqual([])
    expect(tileIds(createState())).toEqual([])
  })
})

describe('buildChatInputTiles connectors tile', () => {
  const items = [
    {
      id: 'c1',
      slug: 'notion',
      title: 'Notion',
      host: 'mcp.notion.com',
      status: 'ready' as const,
      toolMode: 'manual' as const,
      presetId: null,
      isIconAvailable: false,
    },
    {
      id: 'c2',
      slug: 'linear',
      title: 'Linear',
      host: 'mcp.linear.app',
      status: 'ready' as const,
      toolMode: 'manual' as const,
      presetId: null,
      isIconAvailable: false,
    },
  ]

  function withConnectors(
    selectedIds: string[],
    visible = true,
    overrides: StateOverrides = {},
  ) {
    return createState({
      connectors: { visible, items, selectedIds },
      ...overrides,
    } as Partial<ChatInputToolsState>)
  }

  it('adds nothing until at least one connector is on', () => {
    expect(tileIds(withConnectors([]))).toEqual([])
    expect(tileIds(createState())).toEqual([])
  })

  it('adds one removable tile named after a single connector', () => {
    const [tile] = buildChatInputTiles(withConnectors(['c1']))

    expect(tile).toMatchObject({
      id: 'connectors',
      section: 'connectors',
      icon: { kind: 'icon', name: 'lucide:cable' },
      caption: 'Connectors',
      value: 'Notion',
      chipLabel: 'Notion',
      removeLabel: 'Turn off connectors',
      isNeutral: false,
      isLocked: false,
    })
  })

  it('counts the connectors that are on', () => {
    const [tile] = buildChatInputTiles(withConnectors(['c1', 'c2']))

    expect(tile?.value).toBe('2')
    expect(tile?.chipLabel).toBe('2 connectors')
    expect(tile?.ariaLabel).toContain('2 connectors')
  })

  it('names the single connector in the accessible label', () => {
    const [tile] = buildChatInputTiles(withConnectors(['c2']))

    expect(tile?.value).toBe('Linear')
    expect(tile?.ariaLabel).toBe(
      'Connector Linear is on for this chat. Open to change.',
    )
  })

  it('ignores selected ids that are no longer selectable', () => {
    expect(tileIds(withConnectors(['gone']))).toEqual([])
    expect(buildChatInputTiles(withConnectors(['c1', 'gone']))[0]?.value)
      .toBe('Notion')
  })

  it('adds nothing while the row is hidden', () => {
    expect(tileIds(withConnectors(['c1'], false))).toEqual([])
  })

  it('adds nothing for a deep research model or before capabilities resolve', () => {
    expect(tileIds(withConnectors(['c1'], true, {
      isDeepResearchModel: true,
    }))).not.toContain('connectors')
    expect(tileIds(withConnectors(['c1'], true, {
      isCapabilityResolved: false,
    }))).toEqual([])
  })

  it('comes after the settings and before the skill tile', () => {
    const state = withConnectors(['c1'], true, {
      memory: { excluded: true },
      skills: {
        visible: true,
        items: [],
        selected: {
          skillId: 'skl1',
          name: 'writing-style',
          version: 1,
          source: 'menu',
        },
      },
    } as StateOverrides)

    expect(tileIds(state)).toEqual(['memory', 'connectors', 'skill'])
  })
})

describe('countSelectedConnectors', () => {
  const manual = {
    id: 'm1',
    slug: 'notion',
    title: 'Notion',
    host: 'mcp.notion.com',
    status: 'ready' as const,
    toolMode: 'manual' as const,
    presetId: null,
    isIconAvailable: false,
  }
  const auto = { ...manual, id: 'a1', slug: 'linear', toolMode: 'auto' as const }
  const alwaysOn = {
    ...manual,
    id: 'o1',
    slug: 'github',
    toolMode: 'always-on' as const,
  }

  function connectorsOf(selectedIds: string[]) {
    return {
      visible: true,
      items: [manual, auto, alwaysOn],
      selectedIds,
    }
  }

  it('counts a Manual connector that is on', () => {
    expect(countSelectedConnectors(connectorsOf(['m1']))).toBe(1)
  })

  it('does not count Auto or Always on connectors', () => {
    expect(countSelectedConnectors(connectorsOf(['m1', 'a1', 'o1']))).toBe(1)
    expect(countSelectedConnectors(connectorsOf(['a1', 'o1']))).toBe(0)
  })

  it('does not count ids that are not in the list', () => {
    expect(countSelectedConnectors(connectorsOf(['gone']))).toBe(0)
  })

  it('is zero with nothing on or without a connectors state', () => {
    expect(countSelectedConnectors(connectorsOf([]))).toBe(0)
    expect(countSelectedConnectors(undefined)).toBe(0)
  })

  it('agrees with the connectors tile for the same state', () => {
    const state = createState({
      connectors: connectorsOf(['m1', 'a1']),
    } as Partial<ChatInputToolsState>)
    const [tile] = buildChatInputTiles(state)

    expect(tile?.id).toBe('connectors')
    expect(tile?.ariaLabel).toContain('Notion')
    expect(countSelectedConnectors(state.connectors)).toBe(1)
  })
})

describe('buildGoogleLinkTile', () => {
  it('is nothing without a suggested file', () => {
    expect(buildGoogleLinkTile(0, false)).toBeNull()
  })

  it('is one accent tile with the Google Drive caption and a name that '
    + 'says what it does', () => {
    const tile = buildGoogleLinkTile(1, false)

    expect(tile).toMatchObject({
      id: 'google-file',
      section: null,
      icon: { kind: 'icon', name: GOOGLE_DRIVE_ICON },
      caption: 'Google Drive',
      value: 'Attach file',
      ariaLabel: 'Attach the Google file from the link',
      removeLabel: 'Dismiss the Google file suggestion',
      isNeutral: false,
      isAuto: false,
      isLocked: false,
      isDisabled: false,
    })
    expect(getChatInputTileToneClass(tile!)).toContain('bg-accent/10')
  })

  it('counts the files in one tile for several links', () => {
    expect(buildGoogleLinkTile(3, false)).toMatchObject({
      value: 'Attach 3 files',
      ariaLabel: 'Attach the Google files from the links',
      removeLabel: 'Dismiss the Google file suggestions',
    })
  })

  it('is disabled while a copy is in flight', () => {
    expect(buildGoogleLinkTile(2, true)?.isDisabled).toBe(true)
  })

  it('is never one of the setting tiles', () => {
    expect(buildChatInputTiles(createState()).map(tile => tile.id))
      .not.toContain('google-file')
  })
})

describe('buildChatInputTiles deep research tile', () => {
  const customResearch: ChatInputToolsState['customResearch'] = {
    visible: true,
    enabled: true,
    blockedReason: '',
    isKeyMissing: false,
    preset: 'quick',
    presets: [
      { value: 'quick', label: 'Quick', sub: '60 sources', testId: 'quick' },
    ],
  }

  it('shows how many sources the next message may use', () => {
    const tiles = buildChatInputTiles(createState({ customResearch }))

    expect(tiles.find(tile => tile.id === 'deep-research')).toMatchObject({
      section: 'research',
      value: '60 sources',
      ariaLabel: 'Deep research is on, up to 60 sources',
      removeLabel: 'Turn off deep research',
    })
  })

  it('keeps the reasoning of the user next to it', () => {
    const tiles = buildChatInputTiles(createState({
      customResearch,
      reasoning: { level: 'high' },
    }))

    expect(tiles.map(tile => tile.id).slice(-2))
      .toEqual(['deep-research', 'reasoning'])
  })

  it('is hidden while the mode is off', () => {
    const tiles = buildChatInputTiles(createState({
      customResearch: { ...customResearch, enabled: false },
    }))

    expect(tiles.some(tile => tile.id === 'deep-research')).toBe(false)
  })
})
