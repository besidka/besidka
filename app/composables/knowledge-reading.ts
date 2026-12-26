import { parseError } from 'evlog'
import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import type {
  KnowledgeReadingResponse,
} from '#shared/utils/project-knowledge-reading'
import {
  KNOWLEDGE_CUT_PAGE_NOTE,
  assembleKnowledgeReadingText,
  fitKnowledgeReading,
  canReadKnowledgeItemWithModel,
  getKnowledgeReadingKind,
} from '#shared/utils/project-knowledge-reading'
import type {
  KnowledgeReadingModel,
  KnowledgeReadingRun,
  KnowledgeTextRoom,
} from '~/types/knowledge-ui.d'
import type { ProjectKnowledgeOutcome } from '~/types/project-knowledge.d'
import type { KnowledgePageImages } from '~/utils/knowledge-page-images'

interface ReadingSession {
  item: KnowledgeItem
  source: KnowledgePageImages | null
  model: KnowledgeReadingModel
  controller: AbortController
  isRequestOnItsWay: boolean
}

type KnowledgeReadingState = Omit<
  KnowledgeReadingRun,
  'readPages' | 'hasText' | 'savablePages' | 'fullLimit'
>

interface KnowledgeReadingOptions {
  projectId: MaybeRefOrGetter<string>
  model: MaybeRefOrGetter<KnowledgeReadingModel>
  getTextRoom: (itemId: string) => KnowledgeTextRoom
  saveText: (
    itemId: string,
    text: string,
  ) => Promise<ProjectKnowledgeOutcome<KnowledgeItem>>
  onSaved?: (item: KnowledgeItem) => void
}

function hasAnyText(pages: ReadonlyMap<number, string>): boolean {
  return [...pages.values()].some(text => text.trim().length > 0)
}

function addCost(
  total: number | null,
  cost: number | null,
): number | null {
  return total === null || cost === null ? null : total + cost
}

/**
 * One "Read with a model" run at a time (BES-219). The browser fetches the
 * original, turns its pages into pictures and sends them in small groups to
 * the user's own model; the text is saved when every page is read. A stopped
 * or failed run pauses and keeps what was read, so the user pays for no page
 * twice: it can go on, be saved as it is or be discarded. A run also pauses
 * before a request whose text would have no room in the project. The run lives
 * where this composable is called, so it does not end when the item sheet
 * closes.
 */
export function useKnowledgeReading(options: KnowledgeReadingOptions) {
  const { handleConsentError } = useLegalConsent()
  const state = shallowRef<KnowledgeReadingState | null>(null)
  const pages = shallowRef<ReadonlyMap<number, string>>(new Map())

  let session: ReadingSession | null = null

  function getFit(current: KnowledgeReadingState) {
    const room = options.getTextRoom(current.itemId)

    return {
      limit: room.limit,
      ...fitKnowledgeReading({
        kind: current.kind,
        totalPages: current.totalPages ?? 0,
        pages: pages.value,
        maxBytes: room.bytes,
      }),
    }
  }

  const run = computed<KnowledgeReadingRun | null>(() => {
    const current = state.value

    if (!current) {
      return null
    }

    const fit = getFit(current)
    const readPages = pages.value.size
    const isAllRead = readPages === current.totalPages
    const isFull = current.totalPages !== null && (
      fit.pages.size < readPages || (!isAllRead && fit.nextPages === 0)
    )

    return {
      ...current,
      readPages,
      hasText: hasAnyText(pages.value),
      savablePages: hasAnyText(fit.pages) ? fit.pages.size : 0,
      fullLimit: isFull ? fit.limit : null,
    }
  })

  const isWorking = computed<boolean>(() => {
    return state.value !== null && state.value.phase !== 'paused'
  })

  function patchRun(patch: Partial<KnowledgeReadingState>): void {
    if (state.value) {
      state.value = { ...state.value, ...patch }
    }
  }

  function itemUrl(itemId: string): string {
    const projectId = encodeURIComponent(toValue(options.projectId))

    return `/api/v1/projects/${projectId}/knowledge/items/`
      + encodeURIComponent(itemId)
  }

  function endSession(): void {
    const ended = session

    session = null
    state.value = null
    pages.value = new Map()
    ended?.controller.abort()
    ended?.source?.close().catch(() => {})
  }

  async function openSource(
    current: ReadingSession,
  ): Promise<KnowledgePageImages> {
    if (current.source) {
      return current.source
    }

    const blob = await $fetch<Blob>(`${itemUrl(current.item.id)}/original`, {
      responseType: 'blob',
      signal: current.controller.signal,
    })
    const source = await openKnowledgePageImages(
      blob,
      getKnowledgeReadingKind(current.item),
    )

    if (session !== current) {
      await source.close()

      throw new DOMException('Reading aborted', 'AbortError')
    }

    current.source = source

    return source
  }

  function listMissingPages(current: ReadingSession): number[] {
    const totalPages = current.source?.totalPages ?? 0

    return Array.from({ length: totalPages }, (_, index) => index + 1)
      .filter(page => !pages.value.has(page))
  }

  async function readGroup(
    current: ReadingSession,
    source: KnowledgePageImages,
    group: number[],
  ): Promise<void> {
    const { signal } = current.controller
    const images: Array<{ page: number, image: string }> = []

    for (const page of group) {
      signal.throwIfAborted()
      images.push({ page, image: await source.renderPage(page) })
    }

    signal.throwIfAborted()

    current.isRequestOnItsWay = true

    const { modelId, gatewayId } = current.model
    const response = await $fetch<KnowledgeReadingResponse>(
      `${itemUrl(current.item.id)}/read`,
      {
        method: 'POST',
        body: { modelId, gatewayId, pages: images },
        signal,
        retry: 0,
      },
    ).finally(() => {
      current.isRequestOnItsWay = false
    })

    if (session !== current) {
      return
    }

    const readPages = new Map(pages.value)

    for (const result of response.pages) {
      if (result.text === null) {
        continue
      }

      readPages.set(
        result.page,
        result.isCut
          ? `${result.text}\n\n${KNOWLEDGE_CUT_PAGE_NOTE}`
          : result.text,
      )
    }

    pages.value = readPages
    patchRun({
      costUsd: addCost(state.value?.costUsd ?? null, response.costUsd),
    })
  }

  async function runSession(current: ReadingSession): Promise<void> {
    try {
      patchRun({
        phase: 'opening',
        modelName: current.model.name,
        isStopping: false,
        error: null,
      })

      const source = await openSource(current)

      patchRun({ phase: 'reading', totalPages: source.totalPages })

      const queue = listMissingPages(current)

      while (queue.length > 0 && state.value && !state.value.isStopping) {
        const { nextPages } = getFit(state.value)

        if (nextPages === 0) {
          break
        }

        await readGroup(current, source, queue.splice(0, nextPages))
      }
    } catch (exception) {
      if (session !== current) {
        return
      }

      if (current.controller.signal.aborted) {
        patchRun({ phase: 'paused' })

        return
      }

      await handleConsentError(exception)
      patchRun({ phase: 'paused', error: parseError(exception) })

      return
    }

    if (session !== current) {
      return
    }

    if (
      state.value?.isStopping
      || run.value?.fullLimit
      || listMissingPages(current).length > 0
    ) {
      patchRun({ phase: 'paused' })

      return
    }

    await save()
  }

  /** Starts a run. Only one can be open: a second start does nothing. */
  async function start(item: KnowledgeItem): Promise<void> {
    if (session || !canReadKnowledgeItemWithModel(item)) {
      return
    }

    session = {
      item,
      source: null,
      model: toValue(options.model),
      controller: new AbortController(),
      isRequestOnItsWay: false,
    }
    pages.value = new Map()
    state.value = {
      itemId: item.id,
      itemName: getKnowledgeItemName(item),
      kind: getKnowledgeReadingKind(item),
      phase: 'opening',
      modelName: session.model.name,
      isStopping: false,
      totalPages: null,
      costUsd: 0,
      error: null,
    }

    await runSession(session)
  }

  /** Reads the pages that are still missing, with the model picked now. */
  async function resume(): Promise<void> {
    if (!session || state.value?.phase !== 'paused') {
      return
    }

    session.model = toValue(options.model)
    session.controller = new AbortController()

    await runSession(session)
  }

  /**
   * Pauses the run. A request on its way is paid for already, so the run waits
   * for its pages first.
   */
  function stop(): void {
    if (session?.isRequestOnItsWay) {
      patchRun({ isStopping: true })

      return
    }

    session?.controller.abort()
  }

  /**
   * Saves what was read and has room. Pages that are missing say so in the
   * text.
   */
  async function save(): Promise<void> {
    const current = session

    if (!current || !state.value) {
      return
    }

    if (!hasAnyText(pages.value)) {
      patchRun({
        phase: 'paused',
        error: parseError(new Error('The model found no text in this file')),
      })

      return
    }

    const text = assembleKnowledgeReadingText({
      kind: getKnowledgeReadingKind(current.item),
      totalPages: current.source?.totalPages ?? 0,
      pages: getFit(state.value).pages,
    })

    if (text.length === 0) {
      patchRun({ phase: 'paused' })

      return
    }

    patchRun({ phase: 'saving', error: null })

    const outcome = await options.saveText(current.item.id, text)

    if (session !== current) {
      return
    }

    if (!outcome.ok) {
      patchRun({ phase: 'paused', error: outcome.parsed })

      return
    }

    endSession()
    options.onSaved?.(outcome.result)
  }

  useEventListener('beforeunload', (event) => {
    if (state.value) {
      event.preventDefault()
    }
  })

  watch(() => toValue(options.projectId), endSession)

  onScopeDispose(endSession)

  return {
    run,
    isWorking,
    start,
    resume,
    stop,
    save,
    discard: endSession,
  }
}
