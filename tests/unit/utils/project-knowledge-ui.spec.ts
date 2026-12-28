import { describe, expect, it } from 'vitest'
import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import type { KnowledgeModelContext } from '~/types/knowledge-ui.d'
import {
  buildKnowledgeMeterCopy,
  canAlwaysIncludeKnowledgeItem,
  computeKnowledgeMeter,
  describeKnowledgeAccountWarning,
  describeKnowledgeExtractError,
  describeKnowledgeFailureDetails,
  describeKnowledgeRemoval,
  estimateKnowledgeItemTokens,
  formatKnowledgeBytes,
  getKnowledgeItemName,
  getKnowledgeItemTypeLabel,
  getKnowledgeTextRoom,
  groupKnowledgeItems,
  isKnowledgeAccountLimitReached,
  isKnowledgePdf,
} from '~/utils/project-knowledge-ui'

function createItem(overrides: Partial<KnowledgeItem> = {}): KnowledgeItem {
  return {
    id: 'item-1',
    projectId: 'project-1',
    kind: 'file',
    fileId: null,
    title: 'README.md',
    description: null,
    relativePath: null,
    folderId: null,
    contentHash: null,
    mediaType: 'text/markdown',
    sizeBytes: 1000,
    pageCount: null,
    textBytes: 1000,
    latinChars: 1000,
    cyrillicChars: 0,
    otherChars: 0,
    extractStatus: 'ready',
    extractError: null,
    extractor: 'text',
    sendAsNativePdf: false,
    pinned: false,
    createdAt: '2026-10-25T00:00:00.000Z',
    updatedAt: '2026-10-25T00:00:00.000Z',
    ...overrides,
  }
}

function createModel(
  overrides: Partial<KnowledgeModelContext> = {},
): KnowledgeModelContext {
  return {
    name: 'Test Model',
    family: 'default',
    contextWindow: 1_000_000,
    maxOutputTokens: 16_000,
    acceptsImages: false,
    acceptsPdf: false,
    inputPrice: 3,
    cacheReadPrice: 0.3,
    isCachingAvailable: true,
    ...overrides,
  }
}

function totalsOf(items: KnowledgeItem[]) {
  return items.reduce((totals, item) => {
    return {
      latinChars: totals.latinChars + item.latinChars,
      cyrillicChars: totals.cyrillicChars + item.cyrillicChars,
      otherChars: totals.otherChars + item.otherChars,
      textBytes: totals.textBytes + item.textBytes,
      items: totals.items + 1,
    }
  }, {
    latinChars: 0,
    cyrillicChars: 0,
    otherChars: 0,
    textBytes: 0,
    items: 0,
  })
}

function meterFor(
  items: KnowledgeItem[],
  model: KnowledgeModelContext,
  mode: 'auto' | 'full' | 'search' = 'auto',
) {
  return computeKnowledgeMeter({
    totals: totalsOf(items),
    items,
    mode,
    model,
  })
}

describe('project-knowledge-ui', () => {
  describe('describeKnowledgeFailureDetails', () => {
    it('joins the why and the fix', () => {
      expect(describeKnowledgeFailureDetails({ why: 'Full', fix: 'Remove' }))
        .toBe('Full Remove')
    })

    it('returns whichever detail exists', () => {
      expect(describeKnowledgeFailureDetails({ why: 'Full' })).toBe('Full')
      expect(describeKnowledgeFailureDetails({ fix: 'Remove' }))
        .toBe('Remove')
    })

    it('returns undefined without details', () => {
      expect(describeKnowledgeFailureDetails({ why: '', fix: undefined }))
        .toBeUndefined()
    })
  })

  describe('item labels', () => {
    it('names an item by its relative path, then its title', () => {
      expect(getKnowledgeItemName(createItem({ relativePath: 'src/a.ts' })))
        .toBe('src/a.ts')
      expect(getKnowledgeItemName(createItem())).toBe('README.md')
    })

    it.each([
      [{ kind: 'note', extractor: 'note' }, 'Note'],
      [{ mediaType: 'application/pdf', fileId: 'file-1' }, 'PDF'],
      [{ extractor: 'client-mammoth', title: 'plan' }, 'DOCX'],
      [{ title: 'budget.xlsx', extractor: 'client-xlsx' }, 'Sheet'],
      [{ title: 'deck.pptx', extractor: 'client-pptx' }, 'Slides'],
      [{ title: 'deck.pptx', extractor: null }, 'Slides'],
      [{ mediaType: 'image/png', fileId: 'file-2', title: 'shot' }, 'Image'],
      [{
        mediaType: 'image/png',
        fileId: 'file-2',
        title: 'shot',
        extractor: 'transcribed',
      }, 'Image'],
      [{ title: 'a.ts' }, 'Text'],
    ] as const)('labels %j as %s', (overrides, label) => {
      expect(getKnowledgeItemTypeLabel(createItem(overrides))).toBe(label)
    })

    it('treats only linked PDFs as PDFs for native sending', () => {
      expect(isKnowledgePdf(createItem({
        mediaType: 'application/pdf',
        fileId: 'file-1',
      }))).toBe(true)
      expect(isKnowledgePdf(createItem({ mediaType: 'application/pdf' })))
        .toBe(false)
    })

    it('formats bytes without a trailing .0', () => {
      expect(formatKnowledgeBytes(2 * 1024 * 1024)).toBe('2 MB')
      expect(formatKnowledgeBytes(1.5 * 1024 * 1024)).toBe('1.5 MB')
      expect(formatKnowledgeBytes(800)).toBe('800 B')
      expect(formatKnowledgeBytes(-5)).toBe('0 B')
    })

    it('maps extract error codes to readable text', () => {
      expect(describeKnowledgeExtractError('ios-update-required')).toBe(
        'Update iOS to extract PDFs, or add it as a PDF for models that '
        + 'read PDFs.',
      )
      expect(describeKnowledgeExtractError('too-large'))
        .toContain('too large')
      expect(describeKnowledgeExtractError('too-many-pages'))
        .toContain(String(KNOWLEDGE_LIMITS.maxPdfPages))
      expect(describeKnowledgeExtractError('binary')).toContain('binary')
      expect(describeKnowledgeExtractError('not-utf8')).toContain('UTF-8')
      expect(describeKnowledgeExtractError('unsupported'))
        .toContain('not supported')
      expect(describeKnowledgeExtractError('text-missing'))
        .toContain('stored text of this item is missing')
      expect(describeKnowledgeExtractError('text-mismatch'))
        .toContain('no longer matches this item')
      expect(describeKnowledgeExtractError('something-new'))
        .toBe('Besidka could not read this file.')
      expect(describeKnowledgeExtractError(null))
        .toBe('Besidka could not read this file.')
      expect(describeKnowledgeExtractError('Upload failed with a message'))
        .toBe('Upload failed with a message')
    })
  })

  describe('describeKnowledgeAccountWarning', () => {
    it('returns null below 90% of the account item limit', () => {
      expect(describeKnowledgeAccountWarning(0)).toBeNull()
      expect(describeKnowledgeAccountWarning(1_799)).toBeNull()
    })

    it('warns from 90% up to the limit', () => {
      expect(describeKnowledgeAccountWarning(1_800)).toBe(
        'Close to your account limit: 1,800 of 2,000 knowledge items across '
        + 'all your projects. New items are blocked at 2,000.',
      )
      expect(describeKnowledgeAccountWarning(1_999)).toContain('1,999 of 2,000')
    })

    it('says the limit is reached at and above it', () => {
      expect(describeKnowledgeAccountWarning(2_000)).toBe(
        'Account limit reached: you have 2,000 of 2,000 knowledge items '
        + 'across all your projects. Remove items from any project to add more.',
      )
      expect(describeKnowledgeAccountWarning(2_001)).toContain('2,001 of 2,000')
    })

    it('tracks the shared limit', () => {
      expect(isKnowledgeAccountLimitReached(KNOWLEDGE_LIMITS.maxItemsPerUser))
        .toBe(true)
      expect(
        isKnowledgeAccountLimitReached(KNOWLEDGE_LIMITS.maxItemsPerUser - 1),
      ).toBe(false)
    })
  })

  describe('groupKnowledgeItems', () => {
    it('groups folder items and keeps the rest loose', () => {
      const items = [
        createItem({ id: 'a', folderId: 'folder-1', relativePath: 'b.ts' }),
        createItem({ id: 'b', title: 'loose' }),
        createItem({ id: 'c', folderId: 'folder-1', relativePath: 'a.ts' }),
        createItem({ id: 'd', folderId: 'folder-2', relativePath: 'x.md' }),
      ]
      const { groups, looseItems } = groupKnowledgeItems(items, {
        'folder-1': 'my-project',
      })

      expect(looseItems.map(item => item.id)).toEqual(['b'])
      expect(groups.map(group => group.name)).toEqual([
        'my-project',
        'Folder 2',
      ])
      expect(groups[0]?.items.map(item => item.id)).toEqual(['c', 'a'])
    })
  })

  describe('computeKnowledgeMeter', () => {
    it('keeps a small knowledge base within budget', () => {
      const state = meterFor([createItem()], createModel())

      expect(state.tokens).toBe(Math.ceil(1000 / 3.5))
      expect(state.decision.mode).toBe('full')
      expect(state.isOverBudget).toBe(false)
      expect(state.budgetTokens).toBe(64_000)
      expect(state.percentage).toBe(Math.round(state.tokens / 64_000 * 100))
    })

    it('goes over the budget of a small context window', () => {
      const items = [createItem({ latinChars: 70_000 })]
      const state = meterFor(items, createModel({ contextWindow: 128_000 }))

      expect(state.budgetTokens).toBe(8960)
      expect(state.isOverBudget).toBe(true)
      expect(state.decision.mode).toBe('search')
      expect(state.decision.reason).toBe('over-budget')
      expect(state.fillPercentage).toBe(100)
      expect(state.percentage).toBeGreaterThan(100)
    })

    it('assumes 128k when the context window is unknown', () => {
      const state = meterFor([createItem()], createModel({
        contextWindow: null,
      }))

      expect(state.contextWindowKnown).toBe(false)
      expect(state.contextWindow).toBe(128_000)
      expect(state.budgetTokens).toBe(8960)
    })

    it('counts Cyrillic text with the family ratio', () => {
      const latin = meterFor([createItem()], createModel({
        family: 'anthropic',
      }))
      const cyrillic = meterFor([
        createItem({ latinChars: 0, cyrillicChars: 1000 }),
      ], createModel({ family: 'anthropic' }))

      expect(cyrillic.tokens).toBeGreaterThan(latin.tokens * 2)
    })

    it('swaps a native PDF to page tokens only on a PDF model', () => {
      const pdf = createItem({
        id: 'pdf',
        fileId: 'file-1',
        mediaType: 'application/pdf',
        pageCount: 4,
        sendAsNativePdf: true,
        latinChars: 3500,
      })
      const textOnly = meterFor([pdf], createModel())
      const native = meterFor([pdf], createModel({ acceptsPdf: true }))

      expect(textOnly.tokens).toBe(1000)
      expect(native.tokens).toBe(4 * KNOWLEDGE_LIMITS.nativePdfPageTokens)
    })

    it('adds image tokens only on a vision model, capped at ten', () => {
      const images = Array.from({ length: 12 }, (_value, index) => {
        return createItem({
          id: `image-${index}`,
          fileId: `file-${index}`,
          mediaType: 'image/png',
          latinChars: 0,
          textBytes: 0,
        })
      })
      const blind = meterFor(images, createModel())
      const vision = meterFor(images, createModel({ acceptsImages: true }))

      expect(blind.tokens).toBe(0)
      expect(vision.tokens).toBe(
        KNOWLEDGE_LIMITS.maxFullInjectImages * KNOWLEDGE_LIMITS.imageTokens,
      )
    })

    it('prices a message with and without caching', () => {
      const items = [createItem({ latinChars: 350_000 })]
      const cached = meterFor(items, createModel(), 'full')
      const uncachedGateway = meterFor(items, createModel({
        isCachingAvailable: false,
      }), 'full')
      const unpriced = meterFor(items, createModel({ inputPrice: null }))

      expect(cached.perMessageCost).toBeCloseTo(0.3)
      expect(cached.perMessageCachedCost).toBeCloseTo(0.03)
      expect(uncachedGateway.perMessageCachedCost).toBeNull()
      expect(unpriced.perMessageCost).toBeNull()
      expect(unpriced.perMessageCachedCost).toBeNull()
    })

    it('reports a forced include that does not fit', () => {
      const items = [createItem({ latinChars: 3_500_000 })]
      const state = meterFor(items, createModel({
        contextWindow: 100_000,
      }), 'full')

      expect(state.decision.notice).toBe('full-does-not-fit')
      expect(state.decision.mode).toBe('search')
    })
  })

  describe('always included items', () => {
    const pinned = createItem({ id: 'rules', pinned: true, latinChars: 35_000 })
    const other = createItem({ id: 'other', latinChars: 350_000 })

    it('sends only the included items in search mode', () => {
      const state = meterFor([pinned, other], createModel(), 'search')

      expect(state.decision.mode).toBe('search')
      expect(state.included.textIds).toEqual(['rules'])
      expect(state.included.tokens).toBe(10_000)
      expect(state.sentTokens).toBe(10_000)
      expect(state.perMessageCost).toBeCloseTo(0.03)
    })

    it('sends everything in full mode whatever is included', () => {
      const state = meterFor([pinned, other], createModel(), 'full')

      expect(state.sentTokens).toBe(state.tokens)
    })

    it('reports an item that does not fit half of the window', () => {
      const state = meterFor([
        createItem({ id: 'huge', pinned: true, latinChars: 350_000 }),
        pinned,
      ], createModel({ contextWindow: 128_000 }))

      expect(state.included.omittedIds).toEqual(['huge'])
      expect(state.included.textIds).toEqual(['rules'])
    })

    it('counts at most ten images', () => {
      const images = Array.from({ length: 12 }, (_value, index) => {
        return createItem({
          id: `image-${index}`,
          fileId: `file-${index}`,
          mediaType: 'image/png',
          extractStatus: 'no-text',
          pinned: true,
          latinChars: 0,
          textBytes: 0,
        })
      })
      const state = meterFor(
        [...images, other],
        createModel({ acceptsImages: true }),
        'search',
      )

      expect(state.included.mediaIds).toHaveLength(10)
      expect(state.included.omittedIds).toEqual([])
    })

    it.each([
      [{ extractStatus: 'ready' }, true],
      [{ extractStatus: 'no-text' }, false],
      [{ extractStatus: 'failed' }, false],
      [{ extractStatus: 'flagged' }, false],
      [{
        extractStatus: 'no-text',
        mediaType: 'image/png',
        fileId: 'file-1',
      }, true],
      [{
        extractStatus: 'no-text',
        mediaType: 'application/pdf',
        fileId: 'file-1',
        sendAsNativePdf: true,
      }, true],
      [{
        extractStatus: 'no-text',
        mediaType: 'application/pdf',
        fileId: 'file-1',
      }, false],
    ] as const)('can include %j: %s', (overrides, expected) => {
      expect(canAlwaysIncludeKnowledgeItem(createItem(overrides)))
        .toBe(expected)
    })
  })

  describe('estimateKnowledgeItemTokens', () => {
    it('estimates one item for the current model', () => {
      expect(estimateKnowledgeItemTokens(createItem(), createModel()))
        .toBe(Math.ceil(1000 / 3.5))
    })
  })

  describe('buildKnowledgeMeterCopy', () => {
    function copyFor(
      items: KnowledgeItem[],
      model: KnowledgeModelContext,
      mode: 'auto' | 'full' | 'search' = 'auto',
    ) {
      return buildKnowledgeMeterCopy({
        state: meterFor(items, model, mode),
        mode,
        modelName: model.name,
      })
    }

    it('describes the within-budget case with cost per message', () => {
      const copy = copyFor(
        [createItem({ latinChars: 35_000 })],
        createModel(),
      )

      expect(copy.headline).toBe('Project knowledge · 10k tokens')
      expect(copy.barLabel).toBe(
        '16% of Test Model\'s full-context budget (64k)',
      )
      expect(copy.summary).toBe('All files are sent with every message')
      expect(copy.costLine).toBe(
        '≈ $0.030 per message, < $0.01 when cached',
      )
      expect(copy.warning).toBeNull()
    })

    it('describes the over-budget case', () => {
      const copy = copyFor(
        [createItem({ latinChars: 70_000 })],
        createModel({ contextWindow: 128_000 }),
      )

      expect(copy.barLabel).toBe('over Test Model\'s budget (9k)')
      expect(copy.summary).toBe(
        'Test Model searches the files when needed · switch to a larger '
        + 'model to include everything',
      )
      expect(copy.costLine).toBeNull()
    })

    it('says so when the mode is forced to search', () => {
      const copy = copyFor([createItem()], createModel(), 'search')

      expect(copy.summary).toContain('Always search is on')
      expect(copy.costLine).toBeNull()
    })

    it('names the included items and their cost in search mode', () => {
      const copy = copyFor([
        createItem({ id: 'rules', pinned: true, latinChars: 35_000 }),
        createItem({ id: 'other', latinChars: 350_000 }),
      ], createModel(), 'search')

      expect(copy.summary).toBe(
        '1 item (~10k tokens) sent with every message, Test Model searches '
        + 'the rest when needed',
      )
      expect(copy.costLine).toBe('≈ $0.030 per message, < $0.01 when cached')
      expect(copy.warning).toBeNull()
    })

    it('warns about an included item that does not fit', () => {
      const copy = copyFor([
        createItem({ id: 'huge', pinned: true, latinChars: 350_000 }),
      ], createModel({ contextWindow: 128_000 }))

      expect(copy.warning).toBe(
        'README.md does not fit Test Model, so the model searches it instead.',
      )
      expect(copy.costLine).toBeNull()
    })

    function createImage(id: string, overrides: Partial<KnowledgeItem> = {}) {
      return createItem({
        id,
        title: `${id}.png`,
        fileId: id,
        mediaType: 'image/png',
        extractStatus: 'no-text',
        latinChars: 0,
        ...overrides,
      })
    }

    it('names an included image and scan that the model does not get', () => {
      const scan = createItem({
        id: 'scan',
        title: 'scan.pdf',
        fileId: 'scan',
        mediaType: 'application/pdf',
        extractStatus: 'no-text',
        latinChars: 0,
        pageCount: 3,
        sendAsNativePdf: true,
        pinned: true,
      })
      const copy = copyFor([
        createItem(),
        scan,
        createImage('sign', { pinned: true }),
        createImage('free'),
      ], createModel({ acceptsImages: false, acceptsPdf: false }), 'search')

      expect(copy.warning).toBe(
        'scan.pdf, sign.png are not sent: Test Model can\'t get these files '
        + 'here.',
      )
    })

    it('does not warn when the model gets the image', () => {
      const copy = copyFor(
        [createImage('sign', { pinned: true })],
        createModel({ acceptsImages: true }),
        'search',
      )

      expect(copy.warning).toBeNull()
    })

    it('names the images above the limit of one message', () => {
      const images = Array.from(
        { length: KNOWLEDGE_LIMITS.maxFullInjectImages + 5 },
        (_unused, index) => createImage(`p${index}`, { pinned: true }),
      )
      const copy = copyFor(
        images,
        createModel({ acceptsImages: true }),
        'search',
      )

      expect(copy.warning).toBe(
        'p10.png, p11.png, p12.png and 2 more are not sent: at most 10 images '
        + 'go along with one message.',
      )
    })

    it('says in full mode which files stay out', () => {
      const copy = copyFor(
        [createItem(), createImage('sign')],
        createModel({ acceptsImages: false }),
        'full',
      )

      expect(copy.summary).toBe(
        'Always include is on: all other files are sent with every message',
      )
      expect(copy.warning).toBe(
        'sign.png is not sent: Test Model can\'t get this file here.',
      )
    })

    it('warns when the included items are above the budget', () => {
      const copy = copyFor([
        createItem({ id: 'big', pinned: true, latinChars: 70_000 }),
      ], createModel({ contextWindow: 128_000 }), 'search')

      expect(copy.warning).toContain('above the recommended budget')
    })

    it('warns when a forced include is above the budget', () => {
      const copy = copyFor(
        [createItem({ latinChars: 400_000 })],
        createModel(),
        'full',
      )

      expect(copy.summary).toContain('Always include is on')
      expect(copy.warning).toContain('above the recommended budget')
    })

    it('warns when a forced include does not fit', () => {
      const copy = copyFor(
        [createItem({ latinChars: 3_500_000 })],
        createModel({ contextWindow: 100_000 }),
        'full',
      )

      expect(copy.warning).toContain('does not fit')
      expect(copy.summary).toContain('searches the files when needed')
    })

    it('notes an unknown context window', () => {
      const copy = copyFor([createItem()], createModel({
        contextWindow: null,
      }))

      expect(copy.warning).toBe('Context window unknown, assuming 128k')
    })

    it('shows a neutral line for an empty project', () => {
      const copy = copyFor([], createModel())

      expect(copy.summary).toBe('Nothing is sent yet')
      expect(copy.headline).toBe('Project knowledge · 0 tokens')
    })
  })
})

describe('getKnowledgeTextRoom', () => {
  const MEGABYTE = 1024 * 1024
  const item = createItem({ id: 'scan', textBytes: 0 })

  it('gives an empty project the whole limit of one item', () => {
    expect(getKnowledgeTextRoom({
      itemId: 'scan',
      items: [item],
      projectTextBytes: 0,
      storage: { used: 0, total: 20 * MEGABYTE },
    })).toEqual({ bytes: KNOWLEDGE_LIMITS.maxItemTextBytes, limit: 'project' })
  })

  it('takes away the text of the other items, not its own old text', () => {
    expect(getKnowledgeTextRoom({
      itemId: 'scan',
      items: [{ ...item, textBytes: MEGABYTE / 2 }],
      projectTextBytes: 1.5 * MEGABYTE,
      storage: null,
    })).toEqual({ bytes: MEGABYTE, limit: 'project' })
  })

  it('knows when the file storage is what runs out', () => {
    expect(getKnowledgeTextRoom({
      itemId: 'scan',
      items: [item],
      projectTextBytes: 0,
      storage: { used: 20 * MEGABYTE - 100, total: 20 * MEGABYTE },
    })).toEqual({ bytes: 100, limit: 'storage' })
  })

  it('is never below zero', () => {
    expect(getKnowledgeTextRoom({
      itemId: 'scan',
      items: [item],
      projectTextBytes: 0,
      storage: { used: 2, total: 1 },
    }).bytes).toBe(0)
  })
})

describe('describeKnowledgeRemoval', () => {
  it('says what is gone for good', () => {
    expect(describeKnowledgeRemoval(createItem())).toBe('Deleting README.md')
    expect(describeKnowledgeRemoval(createItem({ fileId: 'file-1' })))
      .toBe('Removing README.md from this project')
    expect(describeKnowledgeRemoval(createItem({
      fileId: 'file-1',
      extractor: 'transcribed',
    }))).toBe('Removing README.md and deleting the text a model read from it')
  })

  it('says that a file of an organization is deleted', () => {
    expect(describeKnowledgeRemoval(createItem({ fileId: 'file-1' }), true))
      .toBe('Deleting README.md')
  })
})
